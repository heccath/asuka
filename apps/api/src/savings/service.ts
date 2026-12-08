// Service Épargne (plan-finalisation D2) : ouverture, dépôt, retrait, transfert,
// blocage, clôture, relevé. Toutes les opérations qui touchent un solde
// génèrent leur écriture comptable (partie double) et, au guichet, un
// mouvement de la caisse de l'agent.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import {
  postSavingsTransferEntry,
  postSavingsWithdrawalEntry,
} from '../accounting/postings-savings.js';
import { postSavingsDepositEntry } from '../accounting/service.js';
import { recordCashOperation, validatePendingOperation } from '../cash/service.js';
import { requireNotFrozen } from '../common/aml-guard.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  cashOperations,
  cashRegisters,
  clients,
  internalTransfers,
  productParameters,
  products,
  savingsAccountEvents,
  savingsAccounts,
  savingsTransactions,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';
import { getRuleValue } from '../rules/rules.service.js';

export type SavingsChannel = 'guichet' | 'mobile_money' | 'carte' | 'virement';

export function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

const CHANNELS: SavingsChannel[] = ['guichet', 'mobile_money', 'carte', 'virement'];

export function parseChannel(v: unknown): SavingsChannel {
  if (v === undefined || v === null || v === '') return 'guichet';
  if (typeof v === 'string' && (CHANNELS as string[]).includes(v)) return v as SavingsChannel;
  throw new HttpError(
    'channel doit être guichet, mobile_money, carte ou virement.',
    400,
    'bad_request'
  );
}

export function positiveAmount(v: unknown, field = 'amount'): number {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) {
    throw new HttpError(`${field} doit être un montant positif.`, 400, 'bad_request');
  }
  return roundMoney(n);
}

/** Lit un paramètre produit numérique (`5`, `{ v: 5 }` ou `{ valeur: 5 }`). */
export function readNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '' && Number.isFinite(Number(raw))) {
    return Number(raw);
  }
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    return readNumber(o.v ?? o.valeur ?? o.value);
  }
  return null;
}

export async function productParam(productId: string, key: string): Promise<number | null> {
  const rows = await getDb()
    .select({ value: productParameters.value })
    .from(productParameters)
    .where(and(eq(productParameters.productId, productId), eq(productParameters.key, key)))
    .limit(1);
  return rows[0] ? readNumber(rows[0].value) : null;
}

type AccountRow = typeof savingsAccounts.$inferSelect;

async function loadAccount(accountId: string): Promise<AccountRow> {
  const rows = await getDb()
    .select()
    .from(savingsAccounts)
    .where(eq(savingsAccounts.id, accountId))
    .limit(1);
  if (!rows[0]) throw new HttpError("Compte d'épargne introuvable.", 404, 'not_found');
  return rows[0];
}

function requireActive(account: AccountRow): void {
  if (account.status === 'cloture') {
    throw new HttpError('Ce compte est clôturé.', 409, 'conflict');
  }
}

async function registerInfo(
  registerId: string | undefined
): Promise<{ type: string | null; structureId: string | null }> {
  if (!registerId) return { type: null, structureId: null };
  const rows = await getDb()
    .select({ type: cashRegisters.type, structureId: cashRegisters.structureId })
    .from(cashRegisters)
    .where(eq(cashRegisters.id, registerId))
    .limit(1);
  return { type: rows[0]?.type ?? null, structureId: rows[0]?.structureId ?? null };
}

export async function clientStructure(clientId: string): Promise<string | null> {
  const rows = await getDb()
    .select({ structureId: clients.structureId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  return rows[0]?.structureId ?? null;
}

async function logEvent(
  accountId: string,
  type: 'ouverture' | 'blocage' | 'deblocage' | 'cloture',
  amount: number,
  reason: string | null,
  actor: string
): Promise<void> {
  await getDb()
    .insert(savingsAccountEvents)
    .values({ accountId, type, amount: String(amount), reason, createdBy: actor });
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------
export async function listAccounts(includeClosed = false): Promise<Record<string, unknown>[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: savingsAccounts.id,
      accountNo: savingsAccounts.accountNo,
      balance: savingsAccounts.balance,
      blockedAmount: savingsAccounts.blockedAmount,
      status: savingsAccounts.status,
      interestRate: savingsAccounts.interestRate,
      clientId: savingsAccounts.clientId,
      productId: savingsAccounts.productId,
      createdAt: savingsAccounts.createdAt,
      closedAt: savingsAccounts.closedAt,
      closeReason: savingsAccounts.closeReason,
      firstName: clients.firstName,
      lastName: clients.lastName,
      legalName: clients.legalName,
      productName: products.name,
    })
    .from(savingsAccounts)
    .leftJoin(clients, eq(clients.id, savingsAccounts.clientId))
    .leftJoin(products, eq(products.id, savingsAccounts.productId))
    .where(includeClosed ? undefined : eq(savingsAccounts.status, 'actif'))
    .orderBy(desc(savingsAccounts.createdAt));
  return rows.map(r => {
    const { firstName, lastName, legalName, ...rest } = r;
    const name = legalName ?? [firstName, lastName].filter(Boolean).join(' ');
    return { ...rest, clientName: name || r.accountNo };
  });
}

export async function getAccount(accountId: string): Promise<Record<string, unknown>> {
  const all = (await listAccounts(true)).find(a => a.id === accountId);
  if (!all) throw new HttpError("Compte d'épargne introuvable.", 404, 'not_found');
  return all;
}

/** Un mouvement d'épargne, vu calendrier (dépôt, retrait, intérêts, transfert). */
export interface SavingsCalendarItem {
  transactionId: string;
  accountId: string;
  accountNo: string;
  clientName: string | null;
  productName: string | null;
  date: string;
  type: string;
  amount: string;
  channel: string;
}

/** Mouvements d'épargne dont la date tombe dans la période (inclusive), tous comptes confondus. */
export async function listSavingsCalendar(range: {
  from: string;
  to: string;
}): Promise<SavingsCalendarItem[]> {
  const rows = await getDb().execute<Record<string, unknown>>(sql`
    SELECT t.id AS "transactionId",
           a.id AS "accountId",
           a.account_no AS "accountNo",
           COALESCE(c.legal_name, c.first_name || ' ' || c.last_name) AS "clientName",
           p.name AS "productName",
           to_char(t.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
           t.type::text AS type,
           t.amount::text AS amount,
           t.channel::text AS channel
    FROM savings_transactions t
    JOIN savings_accounts a ON a.id = t.account_id
    LEFT JOIN clients c ON c.id = a.client_id
    LEFT JOIN products p ON p.id = a.product_id
    WHERE (t.created_at AT TIME ZONE 'UTC')::date BETWEEN ${range.from}::date AND ${range.to}::date
    ORDER BY t.created_at ASC
  `);
  return rows.rows.map(r => ({
    transactionId: String(r.transactionId),
    accountId: String(r.accountId),
    accountNo: String(r.accountNo),
    clientName: r.clientName == null ? null : String(r.clientName),
    productName: r.productName == null ? null : String(r.productName),
    date: String(r.date),
    type: String(r.type),
    amount: String(r.amount),
    channel: String(r.channel),
  }));
}

export async function listTransactions(accountId: string): Promise<unknown[]> {
  await loadAccount(accountId);
  return getDb()
    .select()
    .from(savingsTransactions)
    .where(eq(savingsTransactions.accountId, accountId))
    .orderBy(desc(savingsTransactions.createdAt));
}

export async function listEvents(accountId: string): Promise<unknown[]> {
  await loadAccount(accountId);
  return getDb()
    .select()
    .from(savingsAccountEvents)
    .where(eq(savingsAccountEvents.accountId, accountId))
    .orderBy(desc(savingsAccountEvents.createdAt));
}

export async function listSavingsProducts(): Promise<Record<string, unknown>[]> {
  const db = getDb();
  const prods = await db
    .select({ id: products.id, code: products.code, name: products.name })
    .from(products)
    .where(and(eq(products.type, 'epargne'), eq(products.status, 'actif')));
  if (prods.length === 0) return [];
  const params = await db
    .select()
    .from(productParameters)
    .where(
      inArray(
        productParameters.productId,
        prods.map(p => p.id)
      )
    );
  return prods.map(p => {
    const get = (k: string) => {
      const row = params.find(x => x.productId === p.id && x.key === k);
      return row ? readNumber(row.value) : null;
    };
    return {
      ...p,
      annualRate: get('taux_annuel'),
      minBalance: get('solde_minimum'),
      minInitialDeposit: get('depot_initial_min'),
    };
  });
}

// ---------------------------------------------------------------------------
// Mouvements de solde (internes, après contrôles)
// ---------------------------------------------------------------------------
async function applyDeposit(input: {
  accountId: string;
  amount: number;
  channel: SavingsChannel;
  actor: string;
  registerId?: string;
}): Promise<string> {
  const db = getDb();
  const updated = await db
    .update(savingsAccounts)
    .set({
      balance: sql`${savingsAccounts.balance} + ${input.amount}`,
      updatedAt: new Date(),
    })
    .where(eq(savingsAccounts.id, input.accountId))
    .returning({ id: savingsAccounts.id });
  if (!updated[0]) throw new HttpError("Compte d'épargne introuvable.", 404, 'not_found');
  const txn = await db
    .insert(savingsTransactions)
    .values({
      accountId: input.accountId,
      type: 'depot',
      amount: String(input.amount),
      channel: input.channel,
      createdBy: input.actor,
    })
    .returning({ id: savingsTransactions.id });
  const reg = await registerInfo(input.registerId);
  await postSavingsDepositEntry({
    txnId: txn[0].id,
    amount: input.amount,
    channel: input.channel,
    registerType: reg.type,
    structureId: reg.structureId,
    createdBy: input.actor,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'savings_transactions',
    entityId: txn[0].id,
    action: 'deposit',
    after: { accountId: input.accountId, amount: input.amount, channel: input.channel },
  });
  return txn[0].id;
}

async function applyWithdrawal(input: {
  account: AccountRow;
  amount: number;
  channel: SavingsChannel;
  actor: string;
  registerId?: string;
  /** Clôture : le solde minimum du produit ne s'applique plus. */
  closing?: boolean;
}): Promise<string> {
  const db = getDb();
  const minBalance = input.closing
    ? 0
    : ((await productParam(input.account.productId, 'solde_minimum')) ?? 0);
  // Mise à jour conditionnelle : le contrôle et le débit sont atomiques.
  const updated = await db
    .update(savingsAccounts)
    .set({
      balance: sql`${savingsAccounts.balance} - ${input.amount}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(savingsAccounts.id, input.account.id),
        sql`${savingsAccounts.balance} - ${savingsAccounts.blockedAmount} >= ${input.amount}`,
        sql`${savingsAccounts.balance} - ${input.amount} >= ${minBalance}`
      )
    )
    .returning({ id: savingsAccounts.id });
  if (!updated[0]) {
    throw new HttpError(
      'Solde disponible insuffisant (montant bloqué ou solde minimum du produit à respecter).',
      400,
      'bad_request'
    );
  }
  const txn = await db
    .insert(savingsTransactions)
    .values({
      accountId: input.account.id,
      type: 'retrait',
      amount: String(input.amount),
      channel: input.channel,
      createdBy: input.actor,
    })
    .returning({ id: savingsTransactions.id });
  const reg = await registerInfo(input.registerId);
  await postSavingsWithdrawalEntry({
    txnId: txn[0].id,
    amount: input.amount,
    channel: input.channel,
    registerType: reg.type,
    structureId: reg.structureId,
    createdBy: input.actor,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'savings_transactions',
    entityId: txn[0].id,
    action: 'savings.withdraw',
    after: { accountId: input.account.id, amount: input.amount, channel: input.channel },
  });
  return txn[0].id;
}

export interface MovementResult {
  id: string;
  status: 'execute' | 'en_attente_double_validation';
  operationId?: string;
  receiptNo?: string | null;
}

function needRegister(channel: SavingsChannel, registerId?: string): void {
  if (channel === 'guichet' && !registerId) {
    throw new HttpError(
      'Une opération au guichet exige la caisse ouverte de l’agent (registerId).',
      400,
      'bad_request'
    );
  }
}

// ---------------------------------------------------------------------------
// Dépôt
// ---------------------------------------------------------------------------
export interface DepositInput {
  accountId: string;
  amount: number;
  channel: SavingsChannel;
  requestedBy: string;
  registerId?: string;
  otpCode?: string;
  counterpartUser?: string;
}

export async function depositToAccount(input: DepositInput): Promise<MovementResult> {
  const amount = positiveAmount(input.amount);
  const account = await loadAccount(input.accountId);
  requireActive(account);
  needRegister(input.channel, input.registerId);

  let receiptNo: string | null | undefined;
  if (input.channel === 'guichet' && input.registerId) {
    const op = await recordCashOperation({
      registerId: input.registerId,
      type: 'encaissement',
      category: 'epargne',
      amount,
      clientId: account.clientId,
      accountId: account.id,
      requestedBy: input.requestedBy,
      otpCode: input.otpCode,
      counterpartUser: input.counterpartUser,
      postAccounting: false,
    });
    if (op.requiresSecondValidation) {
      return { id: op.id, status: 'en_attente_double_validation', operationId: op.id };
    }
    receiptNo = op.receiptNo;
  }
  const id = await applyDeposit({
    accountId: account.id,
    amount,
    channel: input.channel,
    actor: input.requestedBy,
    registerId: input.registerId,
  });
  return { id, status: 'execute', receiptNo };
}

// ---------------------------------------------------------------------------
// Retrait
// ---------------------------------------------------------------------------
export interface WithdrawInput {
  accountId: string;
  amount: number;
  channel: SavingsChannel;
  requestedBy: string;
  registerId?: string;
  otpCode?: string;
  counterpartUser?: string;
  closing?: boolean;
}

export async function withdrawFromAccount(input: WithdrawInput): Promise<MovementResult> {
  const amount = positiveAmount(input.amount);
  const account = await loadAccount(input.accountId);
  requireActive(account);
  await requireNotFrozen(account.clientId);
  needRegister(input.channel, input.registerId);

  const available = Number(account.balance) - Number(account.blockedAmount);
  if (amount > available) {
    throw new HttpError(
      `Solde disponible insuffisant : ${available} FCFA disponibles (montant bloqué déduit).`,
      400,
      'bad_request'
    );
  }
  const minBalance = input.closing
    ? 0
    : ((await productParam(account.productId, 'solde_minimum')) ?? 0);
  if (Number(account.balance) - amount < minBalance) {
    throw new HttpError(
      `Retrait refusé : le solde minimum du produit (${minBalance} FCFA) doit rester sur le compte.`,
      400,
      'bad_request'
    );
  }

  // D7/D2 (phase 5) : plafond de retrait d'épargne — distinct du plafond de
  // caisse (qui déclenche la double validation côté guichet, voir
  // recordCashOperation). Celui-ci est une contrainte MÉTIER de l'épargne
  // (le produit/l'agence limite le retrait, quel que soit le canal) : rejetée
  // net plutôt qu'en double validation, faute d'un flux de validation établi
  // pour les canaux hors guichet (virement, mobile money).
  if (!input.closing) {
    const ceiling = await getRuleValue('epargne.plafond_retrait', {
      productId: account.productId,
    });
    if (ceiling.parOperation !== null && amount > ceiling.parOperation) {
      throw new HttpError(
        `Retrait refusé : le plafond par opération (${ceiling.parOperation} FCFA) est dépassé.`,
        400,
        'bad_request'
      );
    }
    if (ceiling.journalier !== null) {
      const db = getDb();
      const todayTotal = await db.execute<{ total: string }>(sql`
        SELECT COALESCE(SUM(amount), 0)::text AS total
          FROM savings_transactions
         WHERE account_id = ${account.id}::uuid
           AND type = 'retrait'
           AND created_at >= date_trunc('day', now())
      `);
      const already = Number(todayTotal.rows[0]?.total ?? 0);
      if (already + amount > ceiling.journalier) {
        throw new HttpError(
          `Retrait refusé : le plafond journalier (${ceiling.journalier} FCFA) serait dépassé (${already} FCFA déjà retirés aujourd'hui).`,
          400,
          'bad_request'
        );
      }
    }
  }

  let receiptNo: string | null | undefined;
  if (input.channel === 'guichet' && input.registerId) {
    const op = await recordCashOperation({
      registerId: input.registerId,
      type: 'decaissement',
      category: 'epargne',
      amount,
      clientId: account.clientId,
      accountId: account.id,
      requestedBy: input.requestedBy,
      otpCode: input.otpCode,
      counterpartUser: input.counterpartUser,
      postAccounting: false,
    });
    if (op.requiresSecondValidation) {
      return { id: op.id, status: 'en_attente_double_validation', operationId: op.id };
    }
    receiptNo = op.receiptNo;
  }
  const id = await applyWithdrawal({
    account,
    amount,
    channel: input.channel,
    actor: input.requestedBy,
    registerId: input.registerId,
    closing: input.closing,
  });
  return { id, status: 'execute', receiptNo };
}

/** Valide une opération de guichet en attente (plafond dépassé) et l'applique au compte. */
export async function completePendingOperation(input: {
  operationId: string;
  counterpartUser: string;
  otpCode: string;
}): Promise<MovementResult> {
  const db = getDb();
  const ops = await db
    .select()
    .from(cashOperations)
    .where(eq(cashOperations.id, input.operationId))
    .limit(1);
  const op = ops[0];
  if (!op || op.category !== 'epargne' || !op.accountId) {
    throw new HttpError('Opération d’épargne en attente introuvable.', 404, 'not_found');
  }
  const account = await loadAccount(op.accountId);
  requireActive(account);
  const amount = Number(op.amount);
  const actor = op.createdBy ?? input.counterpartUser;
  if (op.type === 'decaissement') {
    await requireNotFrozen(account.clientId);
    const available = Number(account.balance) - Number(account.blockedAmount);
    if (amount > available) {
      throw new HttpError('Solde disponible insuffisant à la validation.', 400, 'bad_request');
    }
  }
  const validated = await validatePendingOperation(input);
  const id =
    op.type === 'decaissement'
      ? await applyWithdrawal({
          account,
          amount,
          channel: 'guichet',
          actor,
          registerId: op.registerId,
        })
      : await applyDeposit({
          accountId: account.id,
          amount,
          channel: 'guichet',
          actor,
          registerId: op.registerId,
        });
  return { id, status: 'execute', operationId: op.id, receiptNo: validated.receiptNo };
}

// ---------------------------------------------------------------------------
// Transfert interne
// ---------------------------------------------------------------------------
export interface TransferInput {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  fee: number;
  requestedBy: string;
}

export async function transferBetweenAccounts(
  input: TransferInput
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (input.fromAccountId === input.toAccountId) {
    throw new HttpError('Transfert impossible vers le même compte.', 400, 'bad_request');
  }
  const amount = positiveAmount(input.amount);
  const fee = roundMoney(Number.isFinite(input.fee) && input.fee > 0 ? input.fee : 0);
  const from = await loadAccount(input.fromAccountId);
  const to = await loadAccount(input.toAccountId);
  requireActive(from);
  requireActive(to);
  await requireNotFrozen(from.clientId);
  await requireNotFrozen(to.clientId);

  const totalDebit = roundMoney(amount + fee);
  const minBalance = (await productParam(from.productId, 'solde_minimum')) ?? 0;
  const updated = await db
    .update(savingsAccounts)
    .set({ balance: sql`${savingsAccounts.balance} - ${totalDebit}`, updatedAt: new Date() })
    .where(
      and(
        eq(savingsAccounts.id, from.id),
        sql`${savingsAccounts.balance} - ${savingsAccounts.blockedAmount} >= ${totalDebit}`,
        sql`${savingsAccounts.balance} - ${totalDebit} >= ${minBalance}`
      )
    )
    .returning({ id: savingsAccounts.id });
  if (!updated[0]) {
    throw new HttpError(
      'Solde insuffisant pour le transfert (montant + commission, montant bloqué et solde minimum déduits).',
      400,
      'bad_request'
    );
  }
  await db
    .update(savingsAccounts)
    .set({ balance: sql`${savingsAccounts.balance} + ${amount}`, updatedAt: new Date() })
    .where(eq(savingsAccounts.id, to.id));

  const receiptRef = `TRF-${Date.now()}`;
  const debit = await db
    .insert(savingsTransactions)
    .values({
      accountId: from.id,
      type: 'transfert',
      amount: String(totalDebit),
      channel: 'guichet',
      receiptRef,
      createdBy: input.requestedBy,
    })
    .returning({ id: savingsTransactions.id });
  const credit = await db
    .insert(savingsTransactions)
    .values({
      accountId: to.id,
      type: 'transfert',
      amount: String(amount),
      channel: 'guichet',
      receiptRef,
      createdBy: input.requestedBy,
    })
    .returning({ id: savingsTransactions.id });
  const transfer = await db
    .insert(internalTransfers)
    .values({
      fromAccountId: from.id,
      toAccountId: to.id,
      amount: String(amount),
      fee: String(fee),
      status: 'execute',
      debitTxnId: debit[0].id,
      creditTxnId: credit[0].id,
      createdBy: input.requestedBy,
    })
    .returning({ id: internalTransfers.id, status: internalTransfers.status });
  await postSavingsTransferEntry({
    transferId: transfer[0].id,
    structureId: await clientStructure(from.clientId),
    amount,
    fee,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'internal_transfers',
    entityId: transfer[0].id,
    action: 'executed',
    after: { fromAccountId: from.id, toAccountId: to.id, amount, fee },
  });
  return { id: transfer[0].id, status: transfer[0].status };
}

// ---------------------------------------------------------------------------
// Ouverture
// ---------------------------------------------------------------------------
export interface OpenAccountInput {
  clientId: string;
  productId: string;
  initialDeposit?: number;
  channel?: SavingsChannel;
  registerId?: string;
  requestedBy: string;
  otpCode?: string;
  counterpartUser?: string;
}

export async function openAccount(
  input: OpenAccountInput
): Promise<{ id: string; accountNo: string; deposit?: MovementResult }> {
  const db = getDb();
  const clientRows = await db.select().from(clients).where(eq(clients.id, input.clientId)).limit(1);
  const client = clientRows[0];
  if (!client || client.deletedAt) throw new HttpError('Client introuvable.', 404, 'not_found');
  if (client.kycStatus !== 'valide') {
    throw new HttpError(
      'Ouverture refusée : le dossier KYC du client doit être validé.',
      409,
      'conflict'
    );
  }
  if (client.amlStatus === 'gel') {
    throw new HttpError(
      'Ouverture refusée : les avoirs de ce client sont gelés (lutte anti-blanchiment).',
      409,
      'conflict'
    );
  }
  if (client.status === 'cloture' || client.status === 'refuse') {
    throw new HttpError(
      'Ouverture refusée : la relation avec ce client est terminée.',
      409,
      'conflict'
    );
  }
  const prodRows = await db
    .select()
    .from(products)
    .where(eq(products.id, input.productId))
    .limit(1);
  const product = prodRows[0];
  if (!product) throw new HttpError('Produit introuvable.', 404, 'not_found');
  if (product.type !== 'epargne' || product.status !== 'actif') {
    throw new HttpError("Le produit doit être un produit d'épargne actif.", 409, 'conflict');
  }

  const initial =
    input.initialDeposit !== undefined && input.initialDeposit !== null
      ? positiveAmount(input.initialDeposit, 'initialDeposit')
      : 0;
  const minInitial = (await productParam(product.id, 'depot_initial_min')) ?? 0;
  if (initial < minInitial) {
    throw new HttpError(
      `Dépôt initial insuffisant : ${minInitial} FCFA minimum pour ce produit.`,
      400,
      'bad_request'
    );
  }
  const channel = input.channel ?? 'guichet';
  if (initial > 0) needRegister(channel, input.registerId);

  const rate = await productParam(product.id, 'taux_annuel');
  const seq = await db.execute<{ n: string }>(
    sql`SELECT nextval('savings_account_no_seq')::text AS n`
  );
  const accountNo = `EP-${String(seq.rows[0].n).padStart(8, '0')}`;
  const created = await db
    .insert(savingsAccounts)
    .values({
      clientId: client.id,
      productId: product.id,
      accountNo,
      interestRate: rate === null ? null : String(rate),
      openedBy: input.requestedBy,
    })
    .returning({ id: savingsAccounts.id });
  await logEvent(created[0].id, 'ouverture', 0, null, input.requestedBy);
  await auditWrite({
    entityType: 'savings_accounts',
    entityId: created[0].id,
    action: 'savings.open',
    after: { accountNo, clientId: client.id, productId: product.id },
  });
  let deposit: MovementResult | undefined;
  if (initial > 0) {
    deposit = await depositToAccount({
      accountId: created[0].id,
      amount: initial,
      channel,
      requestedBy: input.requestedBy,
      registerId: input.registerId,
      otpCode: input.otpCode,
      counterpartUser: input.counterpartUser,
    });
  }
  return { id: created[0].id, accountNo, deposit };
}

// ---------------------------------------------------------------------------
// Blocage / déblocage d'un montant
// ---------------------------------------------------------------------------
function requireReason(reason: unknown): string {
  if (typeof reason !== 'string' || reason.trim().length < 3) {
    throw new HttpError('Un motif (3 caractères minimum) est requis.', 400, 'bad_request');
  }
  return reason.trim();
}

export async function blockAmount(input: {
  accountId: string;
  amount: number;
  reason: unknown;
  actor: string;
}): Promise<{ blockedAmount: number }> {
  const amount = positiveAmount(input.amount);
  const reason = requireReason(input.reason);
  const account = await loadAccount(input.accountId);
  requireActive(account);
  const updated = await getDb()
    .update(savingsAccounts)
    .set({
      blockedAmount: sql`${savingsAccounts.blockedAmount} + ${amount}`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(savingsAccounts.id, account.id),
        sql`${savingsAccounts.blockedAmount} + ${amount} <= ${savingsAccounts.balance}`
      )
    )
    .returning({ blocked: savingsAccounts.blockedAmount });
  if (!updated[0]) {
    throw new HttpError('Le montant à bloquer dépasse le solde du compte.', 400, 'bad_request');
  }
  await logEvent(account.id, 'blocage', amount, reason, input.actor);
  await auditWrite({
    entityType: 'savings_accounts',
    entityId: account.id,
    action: 'savings.block',
    before: { blockedAmount: Number(account.blockedAmount) },
    after: { blockedAmount: Number(updated[0].blocked), reason },
  });
  return { blockedAmount: Number(updated[0].blocked) };
}

export async function unblockAmount(input: {
  accountId: string;
  amount: number;
  reason: unknown;
  actor: string;
}): Promise<{ blockedAmount: number }> {
  const amount = positiveAmount(input.amount);
  const reason = requireReason(input.reason);
  const account = await loadAccount(input.accountId);
  requireActive(account);
  const updated = await getDb()
    .update(savingsAccounts)
    .set({
      blockedAmount: sql`${savingsAccounts.blockedAmount} - ${amount}`,
      updatedAt: new Date(),
    })
    .where(
      and(eq(savingsAccounts.id, account.id), sql`${savingsAccounts.blockedAmount} >= ${amount}`)
    )
    .returning({ blocked: savingsAccounts.blockedAmount });
  if (!updated[0]) {
    throw new HttpError('Le montant à débloquer dépasse le montant bloqué.', 400, 'bad_request');
  }
  await logEvent(account.id, 'deblocage', amount, reason, input.actor);
  await auditWrite({
    entityType: 'savings_accounts',
    entityId: account.id,
    action: 'savings.unblock',
    before: { blockedAmount: Number(account.blockedAmount) },
    after: { blockedAmount: Number(updated[0].blocked), reason },
  });
  return { blockedAmount: Number(updated[0].blocked) };
}

// ---------------------------------------------------------------------------
// Clôture
// ---------------------------------------------------------------------------
export async function closeAccount(input: {
  accountId: string;
  reason: unknown;
  actor: string;
  /** Reversement du solde restant (obligatoire si le solde n'est pas nul). */
  payout?: { channel: SavingsChannel; registerId?: string };
}): Promise<{ id: string; status: string; paidOut: number }> {
  const reason = requireReason(input.reason);
  const account = await loadAccount(input.accountId);
  requireActive(account);
  if (Number(account.blockedAmount) > 0) {
    throw new HttpError(
      'Clôture impossible : un montant est bloqué sur le compte. Débloquez-le d’abord.',
      409,
      'conflict'
    );
  }
  const balance = Number(account.balance);
  let paidOut = 0;
  if (balance > 0) {
    if (!input.payout) {
      throw new HttpError(
        'Le solde n’est pas nul : indiquez comment le reverser au client (payout) pour clôturer.',
        409,
        'conflict'
      );
    }
    const res = await withdrawFromAccount({
      accountId: account.id,
      amount: balance,
      channel: input.payout.channel,
      registerId: input.payout.registerId,
      requestedBy: input.actor,
      closing: true,
    });
    if (res.status !== 'execute') {
      throw new HttpError(
        'Le reversement dépasse le plafond de la caisse : il exige une double validation. Effectuez un retrait validé avant de clôturer.',
        409,
        'conflict'
      );
    }
    paidOut = balance;
  }
  await getDb()
    .update(savingsAccounts)
    .set({ status: 'cloture', closedAt: new Date(), closeReason: reason, updatedAt: new Date() })
    .where(eq(savingsAccounts.id, account.id));
  await logEvent(account.id, 'cloture', paidOut, reason, input.actor);
  await auditWrite({
    entityType: 'savings_accounts',
    entityId: account.id,
    action: 'savings.close',
    before: { status: account.status, balance },
    after: { status: 'cloture', reason, paidOut },
  });
  return { id: account.id, status: 'cloture', paidOut };
}
