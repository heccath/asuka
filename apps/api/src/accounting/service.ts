// Service Comptabilité — Sprint 10–11 (US-O-14 → 18, 21, accounting.md §3-6).
// Prisma pour le CRUD simple, getDb() pour les SQL functions et jointures complexes (RLS).
import { and, eq, gte, inArray, lt, lte, sql, type SQL } from 'drizzle-orm';

import { allocateInterestFirst } from '../common/repayment-allocation.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma, getTenantId } from '../db/context.js';
import {
  bankStatementLines,
  chartAccounts,
  journalEntries,
  journalLines,
  reconciliationItems,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

/** Compte caisse SYSCOHADA selon le type de caisse (seed 0001). */
const CASH_ACCOUNT_BY_REGISTER: Record<string, string> = {
  principale: '531000',
  agence: '532000',
  point_service: '533000',
  mobile: '534000',
};

// Comptes SYSCOHADA utilisés par le postage automatique.
const ACCOUNTS = {
  banque: '521000',
  clientsCredits: '411000',
  epargne: '416000',
  attente: '471000',
  interetsCredits: '761000',
  fraisPenalites: '763000',
  commissions: '762000',
  interetsEpargne: '661000',
} as const;

export type JournalName = 'caisse' | 'banque' | 'operations_diverses' | 'a_nouveaux';

export interface PostingLine {
  accountCode: string;
  debit?: number;
  credit?: number;
  structureId?: string | null;
}

export interface PostEntryInput {
  journal: JournalName;
  entryDate: Date;
  sourceType: string;
  sourceId: string;
  lines: PostingLine[];
  createdBy?: string | null;
  status?: 'brouillon' | 'validee';
}

const accountIdCache = new Map<string, string>();

/** Résout l'id du compte par code SYSCOHADA dans le plan du tenant courant. */
export async function resolveAccountId(code: string): Promise<string> {
  const tenantId = await currentTenantId();
  const key = `${tenantId}|${code}`;
  const cached = accountIdCache.get(key);
  if (cached !== undefined) return cached;
  const db = getDb();
  const rows = await db
    .select({ id: chartAccounts.id })
    .from(chartAccounts)
    .where(eq(chartAccounts.code, code))
    .limit(1);
  if (!rows[0]) {
    throw new HttpError(
      `Compte SYSCOHADA « ${code} » absent du plan comptable : provisionnez-le (seed 0001/0006).`,
      404,
      'not_found'
    );
  }
  accountIdCache.set(key, rows[0].id);
  return rows[0].id;
}

export async function currentTenantId(): Promise<string> {
  return getTenantId();
}

/** Structure posée dans la requête courante (RLS), ou null. */
export async function currentStructureId(): Promise<string | null> {
  const rows = await getDb().execute<{ id: string | null }>(
    sql`SELECT app_current_structure()::text AS id`
  );
  return rows.rows[0]?.id ?? null;
}

/** Refuse une écriture datée dans une période clôturée ou verrouillée. */
export async function assertPeriodOpen(date: Date): Promise<void> {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const rows = await getDb().execute<{ status: string; month: number | null }>(sql`
    SELECT status::text AS status, month FROM accounting_periods
    WHERE year = ${year} AND (month = ${month} OR month IS NULL)
  `);
  const locked = rows.rows.find(
    r => r.status === 'verrouillee' || (r.month !== null && r.status === 'cloturee')
  );
  if (locked) {
    throw new HttpError(
      `Période ${String(month).padStart(2, '0')}/${year} clôturée : aucune écriture n'est possible (réouvrez la période avec un motif).`,
      409,
      'conflict'
    );
  }
}

/** Numéro de pièce : EC-<journal>-<AAAAMMJJ>-<séquence> (par journal et par jour). */
async function nextEntryNo(journal: string, date: Date): Promise<string> {
  const db = getDb();
  const day = date.toISOString().slice(0, 10);
  const rows = await db
    .execute<{ n: string }>(
      sql`
      SELECT (COALESCE(MAX(seq), 0) + 1)::text AS n FROM (
        SELECT CAST(substring(entry_no FROM '[0-9]+$') AS INT) AS seq
        FROM journal_entries
        WHERE journal = ${journal} AND entry_date = ${day}::date
      ) s
    `
    )
    .then(r => r.rows[0]?.n ?? '1');
  return `EC-${journal}-${day.replaceAll('-', '')}-${String(rows).padStart(4, '0')}`;
}

/**
 * Moteur de postage : crée la pièce + ses lignes dans la transaction courante.
 */
export async function postEntry(
  input: PostEntryInput
): Promise<{ id: string; entryNo: string; status: string }> {
  const db = getDb();

  // Idempotence — utiliser Drizzle pour rester sur la même connexion que l'insert
  const existingRows = await db
    .select({
      id: journalEntries.id,
      entryNo: journalEntries.entryNo,
      status: journalEntries.status,
    })
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.sourceType, input.sourceType),
        eq(journalEntries.sourceId, input.sourceId)
      )
    )
    .limit(1);
  if (existingRows[0]) {
    return {
      id: existingRows[0].id,
      entryNo: existingRows[0].entryNo,
      status: existingRows[0].status,
    };
  }

  if (input.lines.length < 2) {
    throw new HttpError(
      'Pièce comptable : au moins deux lignes requises (partie double).',
      400,
      'bad_request'
    );
  }
  const debitTotal = roundMoney(input.lines.reduce((s, l) => s + (l.debit ?? 0), 0));
  const creditTotal = roundMoney(input.lines.reduce((s, l) => s + (l.credit ?? 0), 0));
  if (Math.abs(debitTotal - creditTotal) > 0.001) {
    throw new HttpError(
      `Pièce déséquilibrée : débit ${debitTotal} ≠ crédit ${creditTotal} (US-O-16).`,
      400,
      'bad_request'
    );
  }

  const entryNo = await nextEntryNo(input.journal, input.entryDate);
  // Utiliser getDb() (Drizzle + RLS) pour garantir l'accès aux chart_accounts
  const accountIds = new Map<string, string>();
  for (const line of input.lines) {
    const debit = roundMoney(line.debit ?? 0);
    const credit = roundMoney(line.credit ?? 0);
    if (debit <= 0 && credit <= 0) continue;
    if (!accountIds.has(line.accountCode)) {
      accountIds.set(line.accountCode, await resolveAccountId(line.accountCode));
    }
  }
  const [entry] = await db
    .insert(journalEntries)
    .values({
      journal: input.journal,
      entryNo,
      entryDate: input.entryDate,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      status: input.status ?? 'validee',
      createdBy: input.createdBy ?? null,
      validatedBy: input.status === 'brouillon' ? null : (input.createdBy ?? null),
      validatedAt: input.status === 'brouillon' ? null : new Date(),
    })
    .returning({
      id: journalEntries.id,
      entryNo: journalEntries.entryNo,
      status: journalEntries.status,
    });

  for (const line of input.lines) {
    const debit = roundMoney(line.debit ?? 0);
    const credit = roundMoney(line.credit ?? 0);
    if (debit <= 0 && credit <= 0) continue;
    await db.insert(journalLines).values({
      entryId: entry.id,
      accountId: accountIds.get(line.accountCode) ?? '',
      debit: String(debit),
      credit: String(credit),
      structureId: line.structureId ?? null,
    });
  }
  return { id: entry.id, entryNo: entry.entryNo, status: entry.status };
}

function cashAccount(registerType?: string | null): string {
  return CASH_ACCOUNT_BY_REGISTER[registerType ?? ''] ?? '531000';
}

// ---------------------------------------------------------------------------
// Postage automatique — remboursement
// ---------------------------------------------------------------------------
export interface RepaymentPostingInput {
  repaymentId: string;
  contractId: string;
  amount: number;
  channel: string;
  registerType?: string | null;
  excess: number;
  excessAllocation: 'echeances_suivantes' | 'compte_attente';
  allocations: { installmentId: string; amount: number; lateInterest: number }[];
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}

export async function postRepaymentEntry(input: RepaymentPostingInput): Promise<{ id: string }> {
  const prisma = getPrisma();
  const lines: PostingLine[] = [];
  let principalTotal = 0;
  let interestTotal = 0;
  let feesTotal = 0;
  let lateTotal = 0;

  for (const a of input.allocations) {
    const inst = await prisma.installment.findUnique({
      where: { id: a.installmentId },
      select: { principal: true, interest: true, fees: true },
    });
    if (!inst) continue;
    // Imputation intérêts d'abord (DEC-A13) : un paiement partiel couvre
    // d'abord les intérêts de l'échéance, puis les frais, puis le capital —
    // jamais une répartition prorata entre les trois (anomalie de recette
    // A13 : 37 970 F de capital / 9 113 F d'intérêts sur un paiement partiel,
    // alors que les intérêts dus n'étaient pas couverts).
    const { interestPaid, feesPaid, principalPaid } = allocateInterestFirst(a.amount, {
      interest: Number(inst.interest),
      fees: Number(inst.fees),
      principal: Number(inst.principal),
    });
    principalTotal = roundMoney(principalTotal + principalPaid);
    interestTotal = roundMoney(interestTotal + interestPaid);
    feesTotal = roundMoney(feesTotal + feesPaid);
    lateTotal = roundMoney(lateTotal + a.lateInterest);
  }

  const creditSum = roundMoney(
    principalTotal + interestTotal + feesTotal + lateTotal + input.excess
  );
  const diff = roundMoney(input.amount - creditSum);
  if (Math.abs(diff) > 0.001) {
    interestTotal = roundMoney(interestTotal + diff);
  }

  const debitAccount =
    input.channel === 'guichet' ? cashAccount(input.registerType) : ACCOUNTS.attente;
  lines.push({ accountCode: debitAccount, debit: input.amount, structureId: input.structureId });
  if (principalTotal > 0) {
    lines.push({
      accountCode: ACCOUNTS.clientsCredits,
      credit: principalTotal,
      structureId: input.structureId,
    });
  }
  if (interestTotal > 0) {
    lines.push({
      accountCode: ACCOUNTS.interetsCredits,
      credit: interestTotal,
      structureId: input.structureId,
    });
  }
  if (feesTotal > 0 || lateTotal > 0) {
    lines.push({
      accountCode: ACCOUNTS.fraisPenalites,
      credit: roundMoney(feesTotal + lateTotal),
      structureId: input.structureId,
    });
  }
  if (input.excess > 0) {
    const excessAccount =
      input.excessAllocation === 'compte_attente' ? ACCOUNTS.attente : ACCOUNTS.clientsCredits;
    lines.push({
      accountCode: excessAccount,
      credit: input.excess,
      structureId: input.structureId,
    });
  }

  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'repayment',
    sourceId: input.repaymentId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.repayment',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — dépôt d'épargne (D Caisse | C 416)
// ---------------------------------------------------------------------------
export async function postSavingsDepositEntry(input: {
  txnId: string;
  amount: number;
  channel: string;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const debitAccount =
    input.channel === 'guichet' ? cashAccount(input.registerType) : ACCOUNTS.attente;
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'savings_txn',
    sourceId: input.txnId,
    lines: [
      { accountCode: debitAccount, debit: input.amount, structureId: input.structureId },
      { accountCode: ACCOUNTS.epargne, credit: input.amount, structureId: input.structureId },
    ],
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.savings_deposit',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — décaissement de crédit
// ---------------------------------------------------------------------------
export async function postDisbursementEntry(input: {
  disbursementId: string;
  grossAmount: number;
  feesTotal: number;
  insurancePremium: number;
  savingsBlocked: number;
  netAmount: number;
  channel: string;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const cash = input.channel === 'guichet' ? cashAccount(input.registerType) : ACCOUNTS.attente;
  const lines: PostingLine[] = [
    {
      accountCode: ACCOUNTS.clientsCredits,
      debit: input.grossAmount,
      structureId: input.structureId,
    },
    { accountCode: cash, credit: input.netAmount, structureId: input.structureId },
  ];
  if (input.feesTotal > 0) {
    lines.push({
      accountCode: ACCOUNTS.fraisPenalites,
      credit: input.feesTotal,
      structureId: input.structureId,
    });
  }
  if (input.savingsBlocked > 0) {
    lines.push({
      accountCode: ACCOUNTS.epargne,
      credit: input.savingsBlocked,
      structureId: input.structureId,
    });
  }
  if (input.insurancePremium > 0) {
    lines.push({
      accountCode: ACCOUNTS.attente,
      credit: input.insurancePremium,
      structureId: input.structureId,
    });
  }
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'disbursement',
    sourceId: input.disbursementId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.disbursement',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — transfert entre caisses
// ---------------------------------------------------------------------------
export async function postCashTransferEntry(input: {
  transferId: string;
  amount: number;
  fromRegisterType?: string | null;
  toRegisterType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'cash_transfer',
    sourceId: input.transferId,
    lines: [
      {
        accountCode: cashAccount(input.toRegisterType),
        debit: input.amount,
        structureId: input.structureId,
      },
      {
        accountCode: cashAccount(input.fromRegisterType),
        credit: input.amount,
        structureId: input.structureId,
      },
    ],
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.transfer',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — transfert interne
// ---------------------------------------------------------------------------
export async function postInternalTransferEntry(input: {
  transferId: string;
  amount: number;
  fee: number;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const totalDebit = roundMoney(input.amount + input.fee);
  // La RLS exige la structure sur chaque ligne : à défaut, celle de la requête.
  const structureId = input.structureId ?? (await currentStructureId());
  const lines: PostingLine[] = [
    { accountCode: ACCOUNTS.epargne, debit: totalDebit, structureId },
    { accountCode: ACCOUNTS.epargne, credit: input.amount, structureId },
  ];
  if (input.fee > 0) {
    lines.push({ accountCode: ACCOUNTS.commissions, credit: input.fee, structureId });
  }
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'internal_transfer',
    sourceId: input.transferId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.internal_transfer',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — opérations banque
// ---------------------------------------------------------------------------
export async function postBankMovementEntry(input: {
  opId: string;
  type: 'depot_banque' | 'retrait_banque';
  amount: number;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const cash = cashAccount(input.registerType);
  const lines: PostingLine[] =
    input.type === 'depot_banque'
      ? [
          { accountCode: ACCOUNTS.banque, debit: input.amount, structureId: input.structureId },
          { accountCode: cash, credit: input.amount, structureId: input.structureId },
        ]
      : [
          { accountCode: cash, debit: input.amount, structureId: input.structureId },
          { accountCode: ACCOUNTS.banque, credit: input.amount, structureId: input.structureId },
        ];
  const entry = await postEntry({
    journal: 'banque',
    entryDate: input.entryDate,
    sourceType: 'cash_operation',
    sourceId: input.opId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.bank_movement',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — opération de caisse générique
// ---------------------------------------------------------------------------
const DEBIT_MAP: Record<string, string> = {
  echeance: ACCOUNTS.clientsCredits,
  epargne: ACCOUNTS.epargne,
  credit: ACCOUNTS.clientsCredits,
  tontine: ACCOUNTS.epargne,
  caution: ACCOUNTS.attente,
  frais: ACCOUNTS.fraisPenalites,
  autre: ACCOUNTS.attente,
};

export async function postGenericCashOpEntry(input: {
  opId: string;
  type: 'encaissement' | 'decaissement';
  category: string;
  amount: number;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const cash = cashAccount(input.registerType);
  const counterpart = DEBIT_MAP[input.category] ?? ACCOUNTS.attente;
  const lines: PostingLine[] =
    input.type === 'encaissement'
      ? [
          { accountCode: cash, debit: input.amount, structureId: input.structureId },
          { accountCode: counterpart, credit: input.amount, structureId: input.structureId },
        ]
      : [
          { accountCode: counterpart, debit: input.amount, structureId: input.structureId },
          { accountCode: cash, credit: input.amount, structureId: input.structureId },
        ];
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'cash_operation',
    sourceId: input.opId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({
    entityType: 'journal_entries',
    entityId: entry.id,
    action: 'posted.cash_operation',
  });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// SP10-T2 — Journal, écritures, contre-passation, saisie manuelle
// ---------------------------------------------------------------------------
export interface JournalFilter {
  journal?: string;
  from?: string;
  to?: string;
  structureId?: string;
}

/** Journal : pièces + lignes. US-O-14. */
export async function listJournal(filter: JournalFilter = {}) {
  const clauses: SQL[] = [];
  if (filter.journal) clauses.push(eq(journalEntries.journal, filter.journal));
  if (filter.from) clauses.push(gte(journalEntries.entryDate, new Date(filter.from)));
  if (filter.to)
    clauses.push(lt(journalEntries.entryDate, new Date(new Date(filter.to).getTime() + 86400000)));
  const entries = await getDb()
    .select({
      id: journalEntries.id,
      journal: journalEntries.journal,
      entryNo: journalEntries.entryNo,
      entryDate: journalEntries.entryDate,
      sourceType: journalEntries.sourceType,
      sourceId: journalEntries.sourceId,
      status: journalEntries.status,
      createdAt: journalEntries.createdAt,
    })
    .from(journalEntries)
    .where(and(...clauses))
    .orderBy(sql`entry_date desc, entry_no desc`)
    .limit(500);
  const db = getDb();
  const lines = await db
    .select({
      id: journalLines.id,
      entryId: journalLines.entryId,
      debit: journalLines.debit,
      credit: journalLines.credit,
      accountId: journalLines.accountId,
      accountCode: chartAccounts.code,
      accountLabel: chartAccounts.label,
      structureId: journalLines.structureId,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(
      and(
        ...(filter.structureId ? [eq(journalLines.structureId, filter.structureId)] : []),
        ...clauses
      )
    )
    .orderBy(sql`journal_lines.entry_id, journal_lines.id`);
  const byEntry = new Map<string, (typeof lines)[number][]>();
  for (const l of lines) {
    const arr = byEntry.get(l.entryId) ?? [];
    arr.push(l);
    byEntry.set(l.entryId, arr);
  }
  return entries.map(e => ({ ...e, lines: byEntry.get(e.id) ?? [] }));
}

/** Pièce détaillée (US-O-14). */
export async function getEntry(id: string) {
  const prisma = getPrisma();
  const entry = await prisma.journalEntry.findUnique({ where: { id } });
  if (!entry) throw new HttpError('Pièce inconnue.', 404, 'not_found');
  const db = getDb();
  const lines = await db
    .select({
      id: journalLines.id,
      debit: journalLines.debit,
      credit: journalLines.credit,
      accountCode: chartAccounts.code,
      accountLabel: chartAccounts.label,
      structureId: journalLines.structureId,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .where(eq(journalLines.entryId, id))
    .orderBy(sql`id`);
  return { ...entry, lines };
}

/** Contre-passation (US-O-15). */
export async function reverseEntry(
  id: string,
  reversedBy: string,
  reason?: string
): Promise<{ id: string; entryNo: string }> {
  const db = getDb();
  const originals = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1);
  const original = originals[0];
  if (!original) throw new HttpError('Pièce inconnue.', 404, 'not_found');
  if (original.status === 'contre_passee') {
    throw new HttpError('Pièce déjà contre-passée (US-O-15).', 409, 'conflict');
  }
  if (original.status === 'brouillon') {
    throw new HttpError(
      'Un brouillon ne se contre-passe pas : validez-le d’abord.',
      409,
      'conflict'
    );
  }
  if (original.sourceType === 'contre_passation') {
    throw new HttpError('Une contre-passation ne peut pas être contre-passée.', 409, 'conflict');
  }
  await assertPeriodOpen(new Date());
  const lines = await db
    .select({
      debit: journalLines.debit,
      credit: journalLines.credit,
      accountId: journalLines.accountId,
      structureId: journalLines.structureId,
    })
    .from(journalLines)
    .where(eq(journalLines.entryId, id));
  if (lines.length === 0)
    throw new HttpError('Pièce sans lignes : contre-passation impossible.', 409, 'conflict');

  const accountCodes = await db
    .select({ id: chartAccounts.id, code: chartAccounts.code })
    .from(chartAccounts)
    .where(
      inArray(
        chartAccounts.id,
        lines.map(l => l.accountId)
      )
    );
  const codeById = new Map(accountCodes.map(a => [a.id, a.code]));

  const reversedLines: PostingLine[] = lines.map(l => ({
    accountCode: codeById.get(l.accountId) ?? '',
    debit: Number(l.credit),
    credit: Number(l.debit),
    structureId: l.structureId,
  }));

  const entry = await postEntry({
    journal: (original.journal as JournalName) ?? 'operations_diverses',
    entryDate: new Date(),
    sourceType: 'contre_passation',
    sourceId: original.id,
    lines: reversedLines,
    createdBy: reversedBy,
  });
  await db.update(journalEntries).set({ status: 'contre_passee' }).where(eq(journalEntries.id, id));
  await auditWrite({
    entityType: 'journal_entries',
    entityId: original.id,
    action: 'reversed',
    after: { reversalEntryId: entry.id, reason: reason?.trim() || null },
  });
  return { id: entry.id, entryNo: entry.entryNo };
}

/** Saisie manuelle (US-O-16). */
export async function createManualEntry(input: {
  journal?: string;
  entryDate: Date;
  lines: { accountCode: string; debit?: number; credit?: number; structureId?: string | null }[];
  createdBy?: string | null;
}): Promise<{ id: string; entryNo: string; status: string }> {
  const journals = ['caisse', 'banque', 'operations_diverses', 'a_nouveaux'];
  if (input.journal && !journals.includes(input.journal)) {
    throw new HttpError(`Journal « ${input.journal} » inconnu.`, 400, 'bad_request');
  }
  if (Number.isNaN(input.entryDate.getTime())) {
    throw new HttpError('Date de pièce invalide.', 400, 'bad_request');
  }
  for (const l of input.lines) {
    const d = l.debit ?? 0;
    const c = l.credit ?? 0;
    if (d < 0 || c < 0 || (d > 0 && c > 0) || (d === 0 && c === 0)) {
      throw new HttpError(
        `Ligne « ${l.accountCode} » : un montant strictement positif au débit OU au crédit.`,
        400,
        'bad_request'
      );
    }
  }
  await assertPeriodOpen(input.entryDate);
  const structureId = await currentStructureId();
  return postEntry({
    journal: (input.journal as JournalName) ?? 'operations_diverses',
    entryDate: input.entryDate,
    sourceType: 'manual',
    sourceId: crypto.randomUUID(),
    // La RLS exige une structure sur chaque ligne : celle de la requête par défaut.
    lines: input.lines.map(l => ({ ...l, structureId: l.structureId ?? structureId })),
    createdBy: input.createdBy,
    status: 'brouillon',
  });
}

/** Valide une écriture manuelle. */
export async function validateManualEntry(
  id: string,
  validatedBy: string
): Promise<{ status: string }> {
  const db = getDb();
  const draft = await db
    .select({ entryDate: journalEntries.entryDate })
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1);
  if (draft[0]) await assertPeriodOpen(draft[0].entryDate);
  const rows = await db
    .update(journalEntries)
    .set({ status: 'validee', validatedBy, validatedAt: new Date() })
    .where(and(eq(journalEntries.id, id), eq(journalEntries.status, 'brouillon')))
    .returning({ status: journalEntries.status });
  if (!rows[0])
    throw new HttpError(
      'Validation impossible : pièce inconnue ou non brouillon.',
      409,
      'conflict'
    );
  await auditWrite({ entityType: 'journal_entries', entityId: id, action: 'validated.manual' });
  return { status: rows[0].status };
}

// ---------------------------------------------------------------------------
// US-O-17 — Balance générale + grand livre
// ---------------------------------------------------------------------------
export interface BalanceFilter {
  from?: string;
  to?: string;
  structureId?: string;
}

/** Balance générale : total débit/crédit et solde par compte. US-O-17. */
export async function generalBalance(filter: BalanceFilter = {}) {
  const db = getDb();
  const clauses: SQL[] = [];
  if (filter.from) clauses.push(gte(journalEntries.entryDate, new Date(filter.from)));
  if (filter.to)
    clauses.push(lt(journalEntries.entryDate, new Date(new Date(filter.to).getTime() + 86400000)));
  if (filter.structureId) clauses.push(eq(journalLines.structureId, filter.structureId));
  clauses.push(sql`journal_entries.status <> 'brouillon'`);

  const rows = await db
    .select({
      code: chartAccounts.code,
      label: chartAccounts.label,
      type: chartAccounts.type,
      debit: sql<string>`COALESCE(SUM(journal_lines.debit), 0)::text`,
      credit: sql<string>`COALESCE(SUM(journal_lines.credit), 0)::text`,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(...clauses))
    .groupBy(chartAccounts.code, chartAccounts.label, chartAccounts.type)
    .orderBy(sql`chart_accounts.code`);

  const accounts = rows.map(r => {
    const debit = Number(r.debit);
    const credit = Number(r.credit);
    const soldeDebiteur =
      r.type === 'actif' || r.type === 'charge'
        ? Math.max(0, debit - credit)
        : Math.max(0, credit - debit);
    const soldeCrediteur =
      r.type === 'actif' || r.type === 'charge'
        ? Math.max(0, credit - debit)
        : Math.max(0, debit - credit);
    return {
      code: r.code,
      label: r.label,
      type: r.type,
      debit,
      credit,
      soldeDebiteur,
      soldeCrediteur,
    };
  });
  const totalDebit = roundMoney(accounts.reduce((s, a) => s + a.debit, 0));
  const totalCredit = roundMoney(accounts.reduce((s, a) => s + a.credit, 0));
  return {
    accounts,
    totalDebit,
    totalCredit,
    balanced: Math.abs(totalDebit - totalCredit) <= 0.001,
  };
}

/** Grand livre d'un compte. */
export async function generalLedger(accountCode: string, filter: BalanceFilter = {}) {
  const prisma = getPrisma();
  const account = await prisma.chartAccount.findFirst({
    where: { code: accountCode },
  });
  if (!account) throw new HttpError(`Compte « ${accountCode} » inconnu.`, 404, 'not_found');

  const db = getDb();
  const clauses: SQL[] = [eq(chartAccounts.code, accountCode)];
  if (filter.from) clauses.push(gte(journalEntries.entryDate, new Date(filter.from)));
  if (filter.to)
    clauses.push(lt(journalEntries.entryDate, new Date(new Date(filter.to).getTime() + 86400000)));
  if (filter.structureId) clauses.push(eq(journalLines.structureId, filter.structureId));
  clauses.push(sql`journal_entries.status <> 'brouillon'`);

  const rows = await db
    .select({
      entryId: journalLines.entryId,
      entryNo: journalEntries.entryNo,
      entryDate: journalEntries.entryDate,
      debit: journalLines.debit,
      credit: journalLines.credit,
      structureId: journalLines.structureId,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(...clauses))
    .orderBy(sql`journal_entries.entry_date, journal_lines.id`);

  const totalDebit = roundMoney(rows.reduce((s, r) => s + Number(r.debit), 0));
  const totalCredit = roundMoney(rows.reduce((s, r) => s + Number(r.credit), 0));
  return {
    account: { code: account.code, label: account.label, type: account.type },
    lines: rows,
    totalDebit,
    totalCredit,
    balance: roundMoney(totalDebit - totalCredit),
  };
}

// ---------------------------------------------------------------------------
// SP11-T2 — États financiers + export FEC (US-O-21)
// ---------------------------------------------------------------------------
export interface StatementFilter {
  from?: string;
  to?: string;
  structureId?: string;
}

async function classSums(
  filters: { from?: string; to?: string; structureId?: string },
  cumulative: boolean
) {
  const db = getDb();
  const clauses: SQL[] = [sql`journal_entries.status <> 'brouillon'`];
  if (filters.structureId) clauses.push(eq(journalLines.structureId, filters.structureId));
  if (cumulative) {
    if (filters.to) clauses.push(lte(journalEntries.entryDate, new Date(filters.to)));
  } else {
    if (filters.from) clauses.push(gte(journalEntries.entryDate, new Date(filters.from)));
    if (filters.to)
      clauses.push(
        lt(journalEntries.entryDate, new Date(new Date(filters.to).getTime() + 86400000))
      );
  }
  const rows = await db
    .select({
      class: chartAccounts.class,
      type: chartAccounts.type,
      debit: sql<string>`COALESCE(SUM(journal_lines.debit), 0)::text`,
      credit: sql<string>`COALESCE(SUM(journal_lines.credit), 0)::text`,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(...clauses))
    .groupBy(chartAccounts.class, chartAccounts.type);
  return rows;
}

export async function financialStatements(filters: StatementFilter = {}) {
  const bilan = await classSums(filters, true);
  const resultat = await classSums(filters, false);
  const sumBy = (rows: typeof bilan, predicate: (r: (typeof bilan)[number]) => boolean) =>
    roundMoney(
      rows.filter(predicate).reduce((s, r) => s + (Number(r.credit) - Number(r.debit)), 0)
    );
  const actif = sumBy(bilan, r => r.type === 'actif');
  const passif = sumBy(bilan, r => r.type === 'passif');
  const produits = sumBy(resultat, r => r.type === 'produit' || r.class === 7);
  const charges = sumBy(resultat, r => r.type === 'charge' || r.class === 6);
  return {
    bilan: { actif, passif, ecart: roundMoney(actif - passif) },
    resultat: { produits, charges, resultat: roundMoney(produits - charges) },
  };
}

/** Export FEC (US-O-21). */
export async function exportFec(
  filters: { from?: string; to?: string; structureId?: string } = {}
) {
  const db = getDb();
  const clauses: SQL[] = [];
  if (filters.from) clauses.push(gte(journalEntries.entryDate, new Date(filters.from)));
  if (filters.to)
    clauses.push(lt(journalEntries.entryDate, new Date(new Date(filters.to).getTime() + 86400000)));
  if (filters.structureId) {
    clauses.push(
      sql`journal_entries.id IN (SELECT DISTINCT entry_id FROM journal_lines WHERE structure_id = ${filters.structureId})`
    );
  }
  clauses.push(eq(journalEntries.status, 'validee'));

  const rows = await db
    .select({
      journal: journalEntries.journal,
      entryNo: journalEntries.entryNo,
      entryDate: journalEntries.entryDate,
      accountCode: chartAccounts.code,
      accountLabel: chartAccounts.label,
      debit: journalLines.debit,
      credit: journalLines.credit,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(and(...clauses))
    .orderBy(sql`journal_entries.entry_date, journal_entries.entry_no, journal_lines.id`);

  const esc = (v: string | number | Date | null | undefined): string => {
    const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '');
    return `"${s.replaceAll('"', '""')}"`;
  };
  const header =
    'JournalCode;JournalLib;CompteNum;CompteLib;DatePiece;PieceNum;Debit;Credit;Devise';
  const body = rows.map(r =>
    [
      esc(r.journal),
      esc(
        r.journal === 'caisse'
          ? 'Journal de caisse'
          : r.journal === 'banque'
            ? 'Journal de banque'
            : r.journal
      ),
      esc(r.accountCode),
      esc(r.accountLabel),
      esc(r.entryDate),
      esc(r.entryNo),
      esc(Number(r.debit).toFixed(2)),
      esc(Number(r.credit).toFixed(2)),
      esc('XOF'),
    ].join(';')
  );
  return [header, ...body].join('\r\n') + '\r\n';
}

// ---------------------------------------------------------------------------
// SP11-T1 — Rapprochement bancaire (US-O-18)
// ---------------------------------------------------------------------------
export interface BankAccountInput {
  accountNo: string;
  bankName: string;
  label: string;
  chartAccountCode: string;
}

export async function createBankAccount(input: BankAccountInput): Promise<{ id: string }> {
  const prisma = getPrisma();
  const chartAccountId = await resolveAccountId(input.chartAccountCode);
  try {
    const row = await prisma.bankAccount.create({
      data: {
        accountNo: input.accountNo,
        bankName: input.bankName,
        label: input.label,
        chartAccountId,
      },
    });
    await auditWrite({ entityType: 'bank_accounts', entityId: row.id, action: 'created' });
    return { id: row.id };
  } catch {
    throw new HttpError(`Un compte bancaire « ${input.accountNo} » existe déjà.`, 409, 'conflict');
  }
}

/** Plan comptable du tenant (sélecteur de comptes de la saisie manuelle). */
export async function listChartAccounts() {
  return getDb()
    .select({
      code: chartAccounts.code,
      label: chartAccounts.label,
      type: chartAccounts.type,
      class: chartAccounts.class,
    })
    .from(chartAccounts)
    .orderBy(sql`code`);
}

export async function listBankAccounts() {
  const prisma = getPrisma();
  return prisma.bankAccount.findMany({ orderBy: { label: 'asc' } });
}

export interface ImportStatementInput {
  bankAccountId: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: number;
  closingBalance: number;
  fileName?: string;
  importedBy?: string | null;
  csv: string;
}

export async function importBankStatement(
  input: ImportStatementInput
): Promise<{ id: string; lines: number }> {
  const prisma = getPrisma();
  const stmt = await prisma.bankStatement.create({
    data: {
      bankAccountId: input.bankAccountId,
      periodStart: new Date(input.periodStart),
      periodEnd: new Date(input.periodEnd),
      openingBalance: String(input.openingBalance),
      closingBalance: String(input.closingBalance),
      fileName: input.fileName,
      importedBy: input.importedBy ?? null,
    },
    select: { id: true },
  });

  let count = 0;
  for (const raw of input.csv.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(';');
    if (parts.length < 3) continue;
    const [d, label, amount] = parts;
    const ref = parts[3]?.trim() || null;
    const date = new Date(d.trim());
    if (Number.isNaN(date.getTime())) continue;
    const amountValue = Number(amount.replace(',', '.'));
    if (!Number.isFinite(amountValue)) continue;
    try {
      await prisma.bankStatementLine.create({
        data: {
          statementId: stmt.id,
          lineDate: date,
          label: label.trim(),
          amount: String(amountValue),
          ref,
        },
      });
    } catch {
      // index unique partiel — doublon ignoré
    }
    count++;
  }
  if (count === 0)
    throw new HttpError(
      'Relevé vide : aucune ligne valide (date;label;montant;ref).',
      400,
      'bad_request'
    );
  await prisma.bankStatement.update({
    where: { id: stmt.id },
    data: { status: 'en_rapprochement' },
  });
  await auditWrite({ entityType: 'bank_statements', entityId: stmt.id, action: 'imported' });
  return { id: stmt.id, lines: count };
}

export async function listBankStatements(bankAccountId?: string) {
  const prisma = getPrisma();
  return prisma.bankStatement.findMany({
    where: bankAccountId ? { bankAccountId } : undefined,
    orderBy: { periodEnd: 'desc' },
  });
}

/** Auto-lettrage (US-O-18). */
export async function reconcileStatement(
  statementId: string,
  matchedBy: string
): Promise<{ matched: number; pending: number }> {
  const prisma = getPrisma();
  const stmt = await prisma.bankStatement.findUnique({ where: { id: statementId } });
  if (!stmt) throw new HttpError('Relevé inconnu.', 404, 'not_found');

  const lines = await prisma.bankStatementLine.findMany({
    where: { statementId },
    orderBy: { lineDate: 'asc' },
  });

  const db = getDb();
  let matched = 0;
  for (const line of lines) {
    const existingItem = await prisma.reconciliationItem.findFirst({
      where: { statementLineId: line.id },
    });
    if (existingItem) continue;

    const from = new Date(line.lineDate.getTime() - 7 * 86400000);
    const to = new Date(line.lineDate.getTime() + 7 * 86400000);
    const bankAccountId = await resolveAccountId(ACCOUNTS.banque);
    const candidates = await db
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .innerJoin(journalLines, eq(journalLines.entryId, journalEntries.id))
      .where(
        and(
          eq(journalLines.accountId, bankAccountId),
          sql`ABS(journal_lines.debit - journal_lines.credit) = ${String(Math.abs(Number(line.amount)))}`,
          gte(journalEntries.entryDate, from),
          lt(journalEntries.entryDate, to),
          eq(journalEntries.status, 'validee')
        )
      )
      .limit(3);
    const best = candidates[0];
    if (best) {
      await prisma.reconciliationItem.create({
        data: {
          statementLineId: line.id,
          entryId: best.id,
          status: 'lettre',
          matchedBy,
          matchedAt: new Date(),
        },
      });
      matched++;
    } else {
      await prisma.reconciliationItem.create({
        data: {
          statementLineId: line.id,
          status: 'ecart',
        },
      });
    }
  }
  const remaining = await prisma.reconciliationItem.count({
    where: {
      statementLine: { statementId },
      status: { in: ['en_attente', 'ecart'] },
    },
  });
  await auditWrite({
    entityType: 'bank_statements',
    entityId: statementId,
    action: 'reconciled',
    after: { matched, pending: remaining },
  });
  return { matched, pending: remaining };
}

/** Écarts d'un relevé + pièces lettrées (SC-BO-27). */
export async function listReconciliation(statementId: string) {
  const db = getDb();
  const items = await db
    .select({
      id: reconciliationItems.id,
      lineDate: bankStatementLines.lineDate,
      label: bankStatementLines.label,
      amount: bankStatementLines.amount,
      ref: bankStatementLines.ref,
      status: reconciliationItems.status,
      justification: reconciliationItems.justification,
      entryId: reconciliationItems.entryId,
    })
    .from(reconciliationItems)
    .innerJoin(bankStatementLines, eq(bankStatementLines.id, reconciliationItems.statementLineId))
    .where(eq(bankStatementLines.statementId, statementId))
    .orderBy(sql`bank_statement_lines.line_date`);
  return items;
}

/** Justification d'un écart (US-O-18). */
export async function justifyReconciliationItem(
  itemId: string,
  justification: string,
  userId: string
): Promise<{ status: string }> {
  const prisma = getPrisma();
  if (!justification || justification.trim().length < 3) {
    throw new HttpError(
      'Justification obligatoire (min. 3 caractères) pour un écart (US-O-18).',
      400,
      'bad_request'
    );
  }
  try {
    const row = await prisma.reconciliationItem.update({
      where: { id: itemId, status: 'ecart' },
      data: {
        status: 'justifie',
        justification: justification.trim(),
        matchedBy: userId,
        matchedAt: new Date(),
      },
      select: { status: true },
    });
    await auditWrite({ entityType: 'reconciliation_items', entityId: itemId, action: 'justified' });
    return { status: row.status };
  } catch {
    throw new HttpError('Écart inconnu ou déjà traité.', 404, 'not_found');
  }
}

/** Valide un relevé rapproché. */
export async function validateBankStatement(
  statementId: string,
  validatedBy: string
): Promise<{ status: string }> {
  const prisma = getPrisma();
  const openCount = await prisma.reconciliationItem.count({
    where: {
      statementLine: { statementId },
      status: 'ecart',
    },
  });
  if (openCount > 0)
    throw new HttpError(
      'Des écarts restent non justifiés : le relevé ne peut pas être validé (US-O-18).',
      409,
      'conflict'
    );
  const row = await prisma.bankStatement.update({
    where: { id: statementId },
    data: { status: 'valide', validatedBy, validatedAt: new Date() },
    select: { status: true },
  });
  await auditWrite({ entityType: 'bank_statements', entityId: statementId, action: 'validated' });
  return { status: row.status };
}
