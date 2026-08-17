// Service Remboursements — Sprint 7–8 (US-C-29 → 36, US-O-02).
// Règles clés (cash-management.md §4.2) :
//  - imputation exacte : l'encaissement règle d'abord les échéances impayées
//    dans l'ordre chronologique (intérêts de retard inclus), puis les
//    échéances courantes ;
//  - trop-perçu : réaffecté aux échéances suivantes ou en compte d'attente
//    selon la règle du produit (excess_allocation) ;
//  - chaque opération est tracée (repayments + cash_operations + auditWrite).
import { eq, sql } from 'drizzle-orm';

import {
  postInternalTransferEntry,
  postRepaymentEntry,
  postSavingsDepositEntry,
} from '../accounting/service.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  cashRegisters,
  contracts,
  installments,
  internalTransfers,
  loanSchedules,
  repayments,
  reschedulings,
  savingsAccounts,
  savingsTransactions,
} from '../db/schema.js';

// ---------------------------------------------------------------------------
// Liste des remboursements (back-office) — remboursements.lire
// ---------------------------------------------------------------------------
export interface RepaymentRow {
  id: string;
  contractId: string;
  contractNo: string | null;
  amount: number;
  channel: string;
  lateInterest: number;
  createdAt: Date;
}

export async function listRepayments(limit = 200): Promise<RepaymentRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: repayments.id,
      contractId: repayments.contractId,
      contractNo: contracts.contractNo,
      amount: repayments.amount,
      channel: repayments.channel,
      lateInterest: repayments.lateInterest,
      createdAt: repayments.createdAt,
    })
    .from(repayments)
    .innerJoin(contracts, eq(contracts.id, repayments.contractId))
    .orderBy(sql`${repayments.createdAt} desc`)
    .limit(limit);
  return rows.map(r => ({
    ...r,
    amount: Number(r.amount),
    lateInterest: Number(r.lateInterest),
    createdAt: new Date(r.createdAt),
  }));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function daysBetween(from: Date, to: Date): number {
  return Math.max(0, Math.floor((to.getTime() - from.getTime()) / 86400000));
}

/** Intérêts de retard : % par jour de retard (product_parameters 'penalite_retard'). */
async function lateRatePerDay(contractId: string, fallback: number): Promise<number> {
  const db = getDb();
  const contract = await db
    .select({ params: contracts.paramsSnapshot })
    .from(contracts)
    .where(eq(contracts.id, contractId))
    .limit(1)
    .then(r => r[0]);
  if (!contract) return fallback;
  const snap = (contract.params as Record<string, unknown> | null) ?? {};
  const penalites = snap.penalites as { retard?: number } | undefined;
  return (penalites?.retard ?? fallback) / 100;
}

/** Échéances du contrat, dans l'ordre chronologique (échéancier initial). */
async function getInstallments(contractId: string) {
  const db = getDb();
  return db
    .select({
      id: installments.id,
      dueDate: installments.dueDate,
      principal: installments.principal,
      interest: installments.interest,
      fees: installments.fees,
      total: installments.total,
      status: installments.status,
      paidAmount: installments.paidAmount,
    })
    .from(installments)
    .innerJoin(loanSchedules, eq(loanSchedules.id, installments.scheduleId))
    .where(eq(loanSchedules.contractId, contractId))
    .orderBy(sql`due_date asc`);
}

// ---------------------------------------------------------------------------
// US-C-30/31/32 — Encaisser un paiement (guichet, mobile money, virement)
// ---------------------------------------------------------------------------
export interface RecordRepaymentInput {
  contractId: string;
  amount: number;
  channel: 'guichet' | 'mobile_money' | 'carte' | 'virement' | 'hors_ligne';
  registerId?: string; // guichet
  excessAllocation?: 'echeances_suivantes' | 'compte_attente';
  clientUuid?: string; // idempotence hors-ligne
  requestedBy: string;
  otpCode?: string;
  counterpartUser?: string;
}

export interface RepaymentResult {
  repaymentId: string;
  allocated: { installmentId: string; amount: number; lateInterest: number }[];
  excess: number;
  excessAllocation: string;
}

/**
 * Imputation exacte d'un encaissement (US-C-32, US-O-02) :
 *  1. échéances impayées par ordre chronologique (principal + intérêts + frais
 *     + intérêts de retard calculés depuis la date d'échéance) ;
 *  2. échéances à venir ensuite ;
 *  3. trop-perçu → échéances suivantes ou compte d'attente.
 * Une opération de caisse est tracée si channel = guichet (US-O-02).
 */
export async function recordRepayment(
  input: RecordRepaymentInput
): Promise<RepaymentResult> {
  const db = getDb();
  const contract = await db
    .select({ id: contracts.id, status: contracts.status, structureId: contracts.structureId })
    .from(contracts)
    .where(eq(contracts.id, input.contractId))
    .limit(1)
    .then(r => r[0]);
  if (!contract) throw new Error('Contrat inconnu.');
  if (contract.status !== 'actif' && contract.status !== 'impaye') {
    throw new Error(`Remboursement refusé : contrat au statut « ${contract.status} ».`);
  }

  let remaining = input.amount;
  const rate = await lateRatePerDay(input.contractId, 0.01);
  const now = new Date();
  const allocated: RepaymentResult['allocated'] = [];

  const list = await getInstallments(input.contractId);
  for (const inst of list) {
    if (remaining <= 0) break;
    if (inst.status === 'payee') continue;

    const dueTotal = Number(inst.total);
    const alreadyPaid = Number(inst.paidAmount);
    const outstanding = roundMoney(Math.max(0, dueTotal - alreadyPaid));
    if (outstanding <= 0) continue;

    // Intérêts de retard si échéance dépassée
    const overdueDays = daysBetween(new Date(inst.dueDate), now);
    const lateInterest = inst.status === 'impayee' || inst.status === 'partielle'
      ? roundMoney(outstanding * rate * overdueDays)
      : 0;

    const toPay = roundMoney(outstanding + lateInterest);
    const pay = roundMoney(Math.min(remaining, toPay));
    const newPaid = roundMoney(alreadyPaid + pay);
    const newStatus =
      newPaid >= dueTotal ? 'payee' : newPaid > 0 ? 'partielle' : inst.status;

    await db
      .update(installments)
      .set({
        paidAmount: String(newPaid),
        status: newStatus,
        paidAt: newStatus === 'payee' ? now : null,
      })
      .where(eq(installments.id, inst.id));
    allocated.push({
      installmentId: inst.id,
      amount: roundMoney(pay - Math.min(lateInterest, pay)),
      lateInterest: Math.min(lateInterest, pay),
    });
    remaining = roundMoney(remaining - pay);
  }

  const excess = remaining;

  // Tracé du paiement (repayments) — un seul enregistrement par encaissement.
  const rep = await db
    .insert(repayments)
    .values({
      contractId: input.contractId,
      installmentId: allocated[0]?.installmentId ?? null,
      amount: String(input.amount),
      channel: input.channel,
      excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
      lateInterest: String(allocated.reduce((s, a) => s + a.lateInterest, 0)),
      clientUuid: input.clientUuid,
      createdBy: input.requestedBy,
    })
    .returning({ id: repayments.id });

  // Guichet → opération de caisse tracée (US-O-02) — sans postage double :
  // l'écriture comptable DÉTAILLÉE est postée ci-dessous (SP10-T1).
  if (input.channel === 'guichet' && input.registerId) {
    const { recordCashOperation } = await import('../cash/service.js');
    await recordCashOperation({
      registerId: input.registerId,
      type: 'encaissement',
      category: 'echeance',
      amount: input.amount,
      contractId: input.contractId,
      requestedBy: input.requestedBy,
      otpCode: input.otpCode,
      counterpartUser: input.counterpartUser,
      postAccounting: false,
    });
  }
  // SP10-T1 — écriture automatique détaillée (accounting.md §3) :
  //   D Caisse | C 411 principal + C 761 intérêts + C 763 pénalités
  //   + C 471 trop-perçu (ou avance sur capital) + C 416 épargne éventuelle.
  const registerType = input.registerId
    ? await getDb()
        .select({ type: cashRegisters.type })
        .from(cashRegisters)
        .where(eq(cashRegisters.id, input.registerId))
        .limit(1)
        .then(r => r[0]?.type)
    : undefined;
  await postRepaymentEntry({
    repaymentId: rep[0].id,
    contractId: input.contractId,
    amount: input.amount,
    channel: input.channel,
    registerType: registerType ?? null,
    excess: excess,
    excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
    allocations: allocated,
    structureId: contract.structureId,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({ entityType: 'repayments', entityId: rep[0].id, action: 'created' });
  return {
    repaymentId: rep[0].id,
    allocated,
    excess,
    excessAllocation: input.excessAllocation ?? 'echeances_suivantes',
  };
}

// ---------------------------------------------------------------------------
// US-C-33 — Remboursement anticipé (total / partiel)
// ---------------------------------------------------------------------------
export interface EarlyRepaymentQuote {
  contractId: string;
  capitalOutstanding: number; // capital restant
  interestToDate: number;     // intérêts courus jusqu'à aujourd'hui
  totalDue: number;           // montant total à payer pour solder
  partial: boolean;
}

/** Calcule le solde exact pour solder le crédit (US-C-33). */
export async function quoteEarlyRepayment(contractId: string): Promise<EarlyRepaymentQuote> {
  const list = await getInstallments(contractId);
  const capitalOutstanding = roundMoney(
    list.reduce((s, i) => s + (Number(i.principal) - Number(i.paidAmount) * (Number(i.principal) / Math.max(Number(i.total), 1))), 0)
  );
  const interestToDate = roundMoney(
    list.reduce((s, i) => s + (Number(i.interest) - Number(i.paidAmount) * (Number(i.interest) / Math.max(Number(i.total), 1))), 0)
  );
  return {
    contractId,
    capitalOutstanding,
    interestToDate,
    totalDue: roundMoney(capitalOutstanding + interestToDate),
    partial: false,
  };
}

/**
 * Anticipation partielle : réduit le capital (les échéances futures sont
 * recalculées à la baisse — règle produit « montant ou durée »). En socle :
 * réduction proportionnelle du capital restant, intérêts futurs recalculés.
 */
export async function partialEarlyRepayment(
  contractId: string,
  amount: number,
  requestedBy: string
): Promise<{ id: string }> {
  const db = getDb();
  const list = await getInstallments(contractId);
  const totalRemaining = roundMoney(
    list.reduce((s, i) => s + Math.max(0, Number(i.total) - Number(i.paidAmount)), 0)
  );
  const ratio = totalRemaining > 0 ? amount / totalRemaining : 0;
  if (ratio >= 1) {
    throw new Error('Anticipation partielle : montant inférieur au solde requis.');
  }
  // Règle simplifiée : on réduit le principal des échéances futures à venir.
  for (const inst of list) {
    if (inst.status === 'payee') continue;
    const outstanding = Number(inst.total) - Number(inst.paidAmount);
    const reduction = roundMoney(outstanding * ratio);
    const newTotal = roundMoney(Number(inst.total) - reduction);
    await db
      .update(installments)
      .set({ total: String(newTotal), principal: String(Math.max(0, Number(inst.principal) - reduction)) })
      .where(eq(installments.id, inst.id));
  }
  const rep = await db
    .insert(repayments)
    .values({
      contractId,
      amount: String(amount),
      channel: 'guichet',
      createdBy: requestedBy,
    })
    .returning({ id: repayments.id });
  await auditWrite({ entityType: 'repayments', entityId: rep[0].id, action: 'early.partial' });
  return { id: rep[0].id };
}

// ---------------------------------------------------------------------------
// US-C-34 — Moratoire (suspension temporaire des échéances)
// ---------------------------------------------------------------------------
export interface MoratoriumInput {
  contractId: string;
  requestedBy: string;
  months: number;
  reason: string;
}

export async function requestMoratorium(
  input: MoratoriumInput
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const list = await getInstallments(input.contractId);
  const future = list.filter(i => new Date(i.dueDate) >= new Date());
  // Décale les échéances futures de `months` mois (US-C-34)
  for (const inst of future.slice(0, input.months)) {
    const d = new Date(inst.dueDate);
    d.setMonth(d.getMonth() + input.months);
    await db
      .update(installments)
      .set({ status: 'suspendue', graceUntil: d })
      .where(eq(installments.id, inst.id));
  }
  await auditWrite({
    entityType: 'contracts',
    entityId: input.contractId,
    action: 'moratorium.requested',
  });
  return { id: input.contractId, status: 'suspendu' };
}

// ---------------------------------------------------------------------------
// US-C-35 — Dépôt d'épargne
// ---------------------------------------------------------------------------
export interface SavingsDepositInput {
  accountId: string;
  amount: number;
  channel: 'guichet' | 'mobile_money' | 'carte' | 'virement';
  requestedBy: string;
  registerId?: string;
}

export async function depositSavings(input: SavingsDepositInput): Promise<{ id: string }> {
  const db = getDb();
  const account = await db
    .select({ id: savingsAccounts.id, balance: savingsAccounts.balance })
    .from(savingsAccounts)
    .where(eq(savingsAccounts.id, input.accountId))
    .limit(1)
    .then(r => r[0]);
  if (!account) throw new Error('Compte d’épargne inconnu.');

  const txn = await db
    .insert(savingsTransactions)
    .values({
      accountId: input.accountId,
      type: 'depot',
      amount: String(input.amount),
      channel: input.channel,
      createdBy: input.requestedBy,
    })
    .returning({ id: savingsTransactions.id });
  await db
    .update(savingsAccounts)
    .set({
      balance: String(roundMoney(Number(account.balance) + input.amount)),
      updatedAt: new Date(),
    })
    .where(eq(savingsAccounts.id, input.accountId));

  if (input.channel === 'guichet' && input.registerId) {
    const { recordCashOperation } = await import('../cash/service.js');
    await recordCashOperation({
      registerId: input.registerId,
      type: 'encaissement',
      category: 'epargne',
      amount: input.amount,
      accountId: input.accountId,
      requestedBy: input.requestedBy,
      postAccounting: false,
    });
  }
  // SP10-T1 — écriture automatique épargne : D Caisse | C 416 (accounting.md §3).
  const registerType = input.registerId
    ? await getDb()
        .select({ type: cashRegisters.type })
        .from(cashRegisters)
        .where(eq(cashRegisters.id, input.registerId))
        .limit(1)
        .then(r => r[0]?.type)
    : undefined;
  const registerStructure = input.registerId
    ? await getDb()
        .select({ structureId: cashRegisters.structureId })
        .from(cashRegisters)
        .where(eq(cashRegisters.id, input.registerId))
        .limit(1)
        .then(r => r[0]?.structureId)
    : undefined;
  await postSavingsDepositEntry({
    txnId: txn[0].id,
    amount: input.amount,
    channel: input.channel,
    registerType: registerType ?? null,
    structureId: registerStructure ?? null,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({ entityType: 'savings_transactions', entityId: txn[0].id, action: 'deposit' });
  return { id: txn[0].id };
}

// ---------------------------------------------------------------------------
// US-C-36 — Transfert interne entre clients (paire débit/crédit + commission)
// ---------------------------------------------------------------------------
export interface InternalTransferInput {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  fee: number;
  requestedBy: string;
}

export async function internalTransfer(
  input: InternalTransferInput
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (input.fromAccountId === input.toAccountId) {
    throw new Error('Transfert impossible vers le même compte.');
  }
  const from = await db
    .select({ id: savingsAccounts.id, balance: savingsAccounts.balance })
    .from(savingsAccounts)
    .where(eq(savingsAccounts.id, input.fromAccountId))
    .limit(1)
    .then(r => r[0]);
  const to = await db
    .select({ id: savingsAccounts.id, balance: savingsAccounts.balance })
    .from(savingsAccounts)
    .where(eq(savingsAccounts.id, input.toAccountId))
    .limit(1)
    .then(r => r[0]);
  if (!from || !to) throw new Error('Compte d’épargne inconnu.');

  const totalDebit = roundMoney(input.amount + input.fee);
  if (Number(from.balance) < totalDebit) {
    throw new Error('Solde insuffisant pour le transfert (montant + commission).');
  }

  const receiptRef = `TRF-${Date.now()}`;
  const debit = await db
    .insert(savingsTransactions)
    .values({
      accountId: input.fromAccountId,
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
      accountId: input.toAccountId,
      type: 'transfert',
      amount: String(input.amount),
      channel: 'guichet',
      receiptRef,
      createdBy: input.requestedBy,
    })
    .returning({ id: savingsTransactions.id });
  await db
    .update(savingsAccounts)
    .set({ balance: String(roundMoney(Number(from.balance) - totalDebit)), updatedAt: new Date() })
    .where(eq(savingsAccounts.id, input.fromAccountId));
  await db
    .update(savingsAccounts)
    .set({ balance: String(roundMoney(Number(to.balance) + input.amount)), updatedAt: new Date() })
    .where(eq(savingsAccounts.id, input.toAccountId));

  const tenantId = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]?.id);
  const transfer = await db
    .insert(internalTransfers)
    .values({
      tenantId: tenantId ?? '',
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amount: String(input.amount),
      fee: String(input.fee),
      status: 'execute',
      debitTxnId: debit[0].id,
      creditTxnId: credit[0].id,
      createdBy: input.requestedBy,
    })
    .returning({ id: internalTransfers.id, status: internalTransfers.status });
  // SP10-T1 — transfert interne : D 416 émetteur (montant + commission)
  // | C 416 bénéficiaire (montant) + C 762 commission (accounting.md §3).
  await postInternalTransferEntry({
    transferId: transfer[0].id,
    amount: input.amount,
    fee: input.fee,
    createdBy: input.requestedBy,
    entryDate: new Date(),
  });
  await auditWrite({
    entityType: 'internal_transfers',
    entityId: transfer[0].id,
    action: 'executed',
  });
  return { id: transfer[0].id, status: transfer[0].status };
}

// ---------------------------------------------------------------------------
// US-C-39 / SP7-T3 — Rééchelonnement (demande + approbation)
// ---------------------------------------------------------------------------
export interface ReschedulingInput {
  contractId: string;
  requestedBy: string;
  downPayment: number;
  months: number;
}

export async function requestRescheduling(
  input: ReschedulingInput
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const existing = await db
    .select({ counter: reschedulings.counter })
    .from(reschedulings)
    .where(eq(reschedulings.contractId, input.contractId))
    .orderBy(sql`counter desc`)
    .limit(1)
    .then(r => r[0]);
  if ((existing?.counter ?? 0) >= 1) {
    throw new Error('Rééchelonnement au-delà du maximum (1 par défaut) : refusé (US-C-39).');
  }
  const rows = await db
    .insert(reschedulings)
    .values({
      contractId: input.contractId,
      requestedBy: input.requestedBy,
      downPayment: String(input.downPayment),
      counter: (existing?.counter ?? 0) + 1,
    })
    .returning({ id: reschedulings.id, status: reschedulings.status });
  await auditWrite({
    entityType: 'reschedulings',
    entityId: rows[0].id,
    action: 'requested',
  });
  return { id: rows[0].id, status: rows[0].status };
}
