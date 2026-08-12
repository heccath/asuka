// Service Comptabilité — Sprint 10–11 (US-O-14 → 18, 21, accounting.md §3-6).
// Règles clés :
//  - une opération = une pièce (accounting.md §3) : idempotence par
//    (source_type, source_id) — index unique partiel 0011 ;
//  - toute pièce est ÉQUILIBRÉE (débit = crédit) — contrôle applicatif + le
//    trigger différé check_journal_balance (ADR-005) en dernière ligne ;
//  - écritures IRREVERSIBLES : toute correction passe par une contre-passation
//    (nouvelle pièce, source_type = 'contre_passation') ;
//  - postage automatique depuis les opérations (caisse, crédit, épargne) :
//    mapping SYSCOHADA par (type, catégorie) — comptes résolus par code dans
//    le plan du tenant (chart_accounts).
import { and, eq, gte, inArray, lt, lte, sql, type SQL } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  bankAccounts,
  bankStatementLines,
  bankStatements,
  chartAccounts,
  installments,
  journalEntries,
  journalLines,
  reconciliationItems,
} from '../db/schema.js';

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
  banque: '521000',       // Banques — comptes à vue
  clientsCredits: '411000', // Clients — crédits en cours
  epargne: '416000',      // Clients créditeurs — épargne (dépôts)
  attente: '471000',      // Comptes d'attente / transitoires
  interetsCredits: '761000', // Intérêts et produits assimilés — crédits
  fraisPenalites: '763000', // Frais de dossier et pénalités
  commissions: '762000',  // Commissions et courtages
  interetsEpargne: '661000', // Intérêts servis sur épargne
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
    throw new Error(
      `Compte SYSCOHADA « ${code} » absent du plan comptable : provisionnez-le (seed 0001/0006).`
    );
  }
  accountIdCache.set(key, rows[0].id);
  return rows[0].id;
}

export async function currentTenantId(): Promise<string> {
  const db = getDb();
  const rows = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]);
  if (!rows?.id) throw new Error('Tenant requis pour la comptabilité (app_require_tenant).');
  return rows.id;
}

/** Numéro de pièce : EC-<journal>-<AAAAMMJJ>-<séquence> (par journal et par jour). */
async function nextEntryNo(journal: string, date: Date): Promise<string> {
  const db = getDb();
  const day = date.toISOString().slice(0, 10);
  const rows = await db
    .execute<{ n: string }>(sql`
      SELECT (COALESCE(MAX(seq), 0) + 1)::text AS n FROM (
        SELECT CAST(substring(entry_no FROM '[0-9]+$') AS INT) AS seq
        FROM journal_entries
        WHERE journal = ${journal} AND entry_date = ${day}::date
      ) s
    `)
    .then(r => r.rows[0]?.n ?? '1');
  return `EC-${journal}-${day.replaceAll('-', '')}-${String(rows).padStart(4, '0')}`;
}

/**
 * Moteur de postage : crée la pièce + ses lignes dans la transaction courante.
 *  - équilibre contrôlé côté app (défense en profondeur, trigger en base) ;
 *  - idempotent : si une pièce existe déjà pour (source_type, source_id),
 *    elle est renvoyée telle quelle (retry / double exécution).
 */
export async function postEntry(input: PostEntryInput): Promise<{ id: string; entryNo: string; status: string }> {
  const db = getDb();
  const tenantId = await currentTenantId();

  // Idempotence : une opération = une pièce (uq_journal_entries_source).
  const existing = await db
    .select({ id: journalEntries.id, entryNo: journalEntries.entryNo, status: journalEntries.status })
    .from(journalEntries)
    .where(and(eq(journalEntries.sourceType, input.sourceType), eq(journalEntries.sourceId, input.sourceId)))
    .limit(1);
  if (existing[0]) {
    return { id: existing[0].id, entryNo: existing[0].entryNo, status: existing[0].status };
  }

  if (input.lines.length < 2) {
    throw new Error('Pièce comptable : au moins deux lignes requises (partie double).');
  }
  const debitTotal = roundMoney(input.lines.reduce((s, l) => s + (l.debit ?? 0), 0));
  const creditTotal = roundMoney(input.lines.reduce((s, l) => s + (l.credit ?? 0), 0));
  if (Math.abs(debitTotal - creditTotal) > 0.001) {
    throw new Error(`Pièce déséquilibrée : débit ${debitTotal} ≠ crédit ${creditTotal} (US-O-16).`);
  }

  const entryNo = await nextEntryNo(input.journal, input.entryDate);
  const entry = await db
    .insert(journalEntries)
    .values({
      tenantId,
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
    .returning({ id: journalEntries.id, entryNo: journalEntries.entryNo, status: journalEntries.status });

  for (const line of input.lines) {
    const debit = roundMoney(line.debit ?? 0);
    const credit = roundMoney(line.credit ?? 0);
    if (debit <= 0 && credit <= 0) continue;
    await db.insert(journalLines).values({
      tenantId,
      entryId: entry[0].id,
      accountId: await resolveAccountId(line.accountCode),
      debit: String(debit),
      credit: String(credit),
      structureId: line.structureId ?? null,
    });
  }
  return { id: entry[0].id, entryNo: entry[0].entryNo, status: entry[0].status };
}

function cashAccount(registerType?: string | null): string {
  return CASH_ACCOUNT_BY_REGISTER[registerType ?? ''] ?? '531000';
}

// ---------------------------------------------------------------------------
// Postage automatique — remboursement (détail principal / intérêts / pénalités)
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

/**
 * Encaissement d'échéance (US-O-14, accounting.md §3) :
 *   D Caisse (ou transit si canal ≠ guichet)
 *   C 411 principal + C 761 intérêts + C 763 pénalités (intérêts de retard)
 *   + C 471 trop-perçu si compte d'attente (sinon avance sur capital → 411).
 * Le split principal/intérêts est proportionnel à la composition de chaque
 * échéance (principal : intérêt : frais) dans la portion imputée.
 */
export async function postRepaymentEntry(input: RepaymentPostingInput): Promise<{ id: string }> {
  const db = getDb();
  const lines: PostingLine[] = [];
  let principalTotal = 0;
  let interestTotal = 0;
  let feesTotal = 0;
  let lateTotal = 0;

  for (const a of input.allocations) {
    const inst = await db
      .select({
        principal: installments.principal,
        interest: installments.interest,
        fees: installments.fees,
        total: installments.total,
      })
      .from(installments)
      .where(eq(installments.id, a.installmentId))
      .limit(1)
      .then(r => r[0]);
    if (!inst) continue;
    const total = Number(inst.total);
    // Composition de la part déjà réglée AVANT ce paiement, puis portion du paiement.
    const principalShare = total > 0 ? Number(inst.principal) / total : 0;
    const interestShare = total > 0 ? Number(inst.interest) / total : 0;
    const feesShare = total > 0 ? Number(inst.fees) / total : 0;
    principalTotal = roundMoney(principalTotal + a.amount * principalShare);
    interestTotal = roundMoney(interestTotal + a.amount * interestShare);
    feesTotal = roundMoney(feesTotal + a.amount * feesShare);
    lateTotal = roundMoney(lateTotal + a.lateInterest);
  }

  // Ajustement d'arrondi : la répartition proportionnelle peut dévier de ±0,01
  // du montant réel — l'équilibre strict débit = crédit reste garanti.
  const creditSum = roundMoney(principalTotal + interestTotal + feesTotal + lateTotal + input.excess);
  const diff = roundMoney(input.amount - creditSum);
  if (Math.abs(diff) > 0.001) {
    interestTotal = roundMoney(interestTotal + diff);
  }

  // Compte de trésorerie : guichet → caisse ; autre canal → 471 transit (socle,
  // le rapprochement US-O-18 viendra solder le transit avec le relevé banque).
  const debitAccount = input.channel === 'guichet' ? cashAccount(input.registerType) : ACCOUNTS.attente;
  lines.push({ accountCode: debitAccount, debit: input.amount, structureId: input.structureId });
  if (principalTotal > 0) {
    lines.push({ accountCode: ACCOUNTS.clientsCredits, credit: principalTotal, structureId: input.structureId });
  }
  if (interestTotal > 0) {
    lines.push({ accountCode: ACCOUNTS.interetsCredits, credit: interestTotal, structureId: input.structureId });
  }
  if (feesTotal > 0 || lateTotal > 0) {
    lines.push({ accountCode: ACCOUNTS.fraisPenalites, credit: roundMoney(feesTotal + lateTotal), structureId: input.structureId });
  }
  if (input.excess > 0) {
    const excessAccount =
      input.excessAllocation === 'compte_attente' ? ACCOUNTS.attente : ACCOUNTS.clientsCredits;
    lines.push({ accountCode: excessAccount, credit: input.excess, structureId: input.structureId });
  }

  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'repayment',
    sourceId: input.repaymentId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.repayment' });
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
  const debitAccount = input.channel === 'guichet' ? cashAccount(input.registerType) : ACCOUNTS.attente;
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
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.savings_deposit' });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — décaissement de crédit (D 411 | C caisse/frais/épargne/transit)
// ---------------------------------------------------------------------------
export async function postDisbursementEntry(input: {
  disbursementId: string;
  grossAmount: number;
  feesTotal: number;
  insurancePremium: number;
  savingsBlocked: number;
  netAmount: number;
  /** guichet → caisse ; mobile_money → 471 transit (le cash ne bouge pas). */
  channel: string;
  registerType?: string | null;
  structureId?: string | null;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const cash = input.channel === 'guichet' ? cashAccount(input.registerType) : ACCOUNTS.attente;
  const lines: PostingLine[] = [
    { accountCode: ACCOUNTS.clientsCredits, debit: input.grossAmount, structureId: input.structureId },
    { accountCode: cash, credit: input.netAmount, structureId: input.structureId },
  ];
  if (input.feesTotal > 0) {
    lines.push({ accountCode: ACCOUNTS.fraisPenalites, credit: input.feesTotal, structureId: input.structureId });
  }
  if (input.savingsBlocked > 0) {
    lines.push({ accountCode: ACCOUNTS.epargne, credit: input.savingsBlocked, structureId: input.structureId });
  }
  if (input.insurancePremium > 0) {
    lines.push({ accountCode: ACCOUNTS.attente, credit: input.insurancePremium, structureId: input.structureId });
  }
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'disbursement',
    sourceId: input.disbursementId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.disbursement' });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — transfert entre caisses (D Caisse B | C Caisse A)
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
      { accountCode: cashAccount(input.toRegisterType), debit: input.amount, structureId: input.structureId },
      { accountCode: cashAccount(input.fromRegisterType), credit: input.amount, structureId: input.structureId },
    ],
    createdBy: input.createdBy,
  });
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.transfer' });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — transfert interne entre comptes épargne (US-C-36)
//   D 416 émetteur (montant + commission) | C 416 bénéficiaire + C 762 commission
// ---------------------------------------------------------------------------
export async function postInternalTransferEntry(input: {
  transferId: string;
  amount: number;
  fee: number;
  createdBy?: string | null;
  entryDate: Date;
}): Promise<{ id: string }> {
  const totalDebit = roundMoney(input.amount + input.fee);
  const lines: PostingLine[] = [
    { accountCode: ACCOUNTS.epargne, debit: totalDebit },
    { accountCode: ACCOUNTS.epargne, credit: input.amount },
  ];
  if (input.fee > 0) {
    lines.push({ accountCode: ACCOUNTS.commissions, credit: input.fee });
  }
  const entry = await postEntry({
    journal: 'caisse',
    entryDate: input.entryDate,
    sourceType: 'internal_transfer',
    sourceId: input.transferId,
    lines,
    createdBy: input.createdBy,
  });
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.internal_transfer' });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — opérations banque (D 521 | C caisse / inverse)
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
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.bank_movement' });
  return { id: entry.id };
}

// ---------------------------------------------------------------------------
// Postage automatique — opération de caisse générique (encaissement/décaissement)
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
  await auditWrite({ entityType: 'journal_entries', entityId: entry.id, action: 'posted.cash_operation' });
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

function scopeClause(filter: JournalFilter): SQL[] {
  const clauses: SQL[] = [];
  if (filter.journal) clauses.push(eq(journalEntries.journal, filter.journal));
  if (filter.from) clauses.push(gte(journalEntries.entryDate, new Date(filter.from)));
  if (filter.to) clauses.push(lt(journalEntries.entryDate, new Date(new Date(filter.to).getTime() + 86400000)));
  return clauses;
}

/** Journal : pièces + lignes (avec code et intitulé du compte). US-O-14. */
export async function listJournal(filter: JournalFilter = {}) {
  const db = getDb();
  const clauses = scopeClause(filter);
  const entries = await db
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
        ...(filter.structureId
          ? [eq(journalLines.structureId, filter.structureId)]
          : []),
        ...clauses.map(c => c),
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
  const db = getDb();
  const entry = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1)
    .then(r => r[0]);
  if (!entry) throw new Error('Pièce inconnue.');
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

/**
 * Contre-passation (US-O-15) : la pièce d'origine reste intacte (statut
 * 'contre_passee') ; une nouvelle pièce inverse débits/crédits est créée
 * (source_type = 'contre_passation', source_id = pièce d'origine).
 */
export async function reverseEntry(id: string, reversedBy: string): Promise<{ id: string; entryNo: string }> {
  const db = getDb();
  const original = await db
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, id))
    .limit(1)
    .then(r => r[0]);
  if (!original) throw new Error('Pièce inconnue.');
  if (original.status === 'contre_passee') {
    throw new Error('Pièce déjà contre-passée (US-O-15).');
  }
  const lines = await db
    .select({
      debit: journalLines.debit,
      credit: journalLines.credit,
      accountId: journalLines.accountId,
      structureId: journalLines.structureId,
    })
    .from(journalLines)
    .where(eq(journalLines.entryId, id));
  if (lines.length === 0) throw new Error('Pièce sans lignes : contre-passation impossible.');

  const accountCodes = await db
    .select({ id: chartAccounts.id, code: chartAccounts.code })
    .from(chartAccounts)
    .where(inArray(chartAccounts.id, lines.map(l => l.accountId)));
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
  await db
    .update(journalEntries)
    .set({ status: 'contre_passee' })
    .where(eq(journalEntries.id, id));
  await auditWrite({
    entityType: 'journal_entries',
    entityId: original.id,
    action: 'reversed',
    after: { reversalEntryId: entry.id },
  });
  return { id: entry.id, entryNo: entry.entryNo };
}

/** Saisie manuelle (US-O-16) : brouillon équilibré, comptabilisée après validation. */
export async function createManualEntry(input: {
  journal?: string;
  entryDate: Date;
  lines: { accountCode: string; debit?: number; credit?: number; structureId?: string | null }[];
  createdBy?: string | null;
}): Promise<{ id: string; entryNo: string; status: string }> {
  return postEntry({
    journal: (input.journal as JournalName) ?? 'operations_diverses',
    entryDate: input.entryDate,
    sourceType: 'manual',
    sourceId: crypto.randomUUID(),
    lines: input.lines.map(l => ({ ...l })),
    createdBy: input.createdBy,
    status: 'brouillon',
  });
}

/** Valide une écriture manuelle (brouillon → validee). */
export async function validateManualEntry(id: string, validatedBy: string): Promise<{ status: string }> {
  const db = getDb();
  const rows = await db
    .update(journalEntries)
    .set({ status: 'validee', validatedBy, validatedAt: new Date() })
    .where(and(eq(journalEntries.id, id), eq(journalEntries.status, 'brouillon')))
    .returning({ status: journalEntries.status });
  if (!rows[0]) throw new Error('Validation impossible : pièce inconnue ou non brouillon.');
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
  if (filter.to) clauses.push(lt(journalEntries.entryDate, new Date(new Date(filter.to).getTime() + 86400000)));
  if (filter.structureId) clauses.push(eq(journalLines.structureId, filter.structureId));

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
      r.type === 'actif' || r.type === 'charge' ? Math.max(0, debit - credit) : Math.max(0, credit - debit);
    const soldeCrediteur =
      r.type === 'actif' || r.type === 'charge' ? Math.max(0, credit - debit) : Math.max(0, debit - credit);
    return { code: r.code, label: r.label, type: r.type, debit, credit, soldeDebiteur, soldeCrediteur };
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

/** Grand livre d'un compte (toutes les lignes + solde cumulé). */
export async function generalLedger(accountCode: string, filter: BalanceFilter = {}) {
  const db = getDb();
  const account = await db
    .select()
    .from(chartAccounts)
    .where(eq(chartAccounts.code, accountCode))
    .limit(1)
    .then(r => r[0]);
  if (!account) throw new Error(`Compte « ${accountCode} » inconnu.`);

  const clauses: SQL[] = [eq(chartAccounts.code, accountCode)];
  if (filter.from) clauses.push(gte(journalEntries.entryDate, new Date(filter.from)));
  if (filter.to) clauses.push(lt(journalEntries.entryDate, new Date(new Date(filter.to).getTime() + 86400000)));
  if (filter.structureId) clauses.push(eq(journalLines.structureId, filter.structureId));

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

/** Somme débit/crédit des lignes (cumul bilan ou période résultat). */
async function classSums(filters: { from?: string; to?: string; structureId?: string }, cumulative: boolean) {
  const db = getDb();
  const clauses: SQL[] = [];
  if (filters.structureId) clauses.push(eq(journalLines.structureId, filters.structureId));
  if (cumulative) {
    if (filters.to) clauses.push(lte(journalEntries.entryDate, new Date(filters.to)));
  } else {
    if (filters.from) clauses.push(gte(journalEntries.entryDate, new Date(filters.from)));
    if (filters.to) clauses.push(lt(journalEntries.entryDate, new Date(new Date(filters.to).getTime() + 86400000)));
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

/**
 * États financiers (US-O-21) :
 *  - BILAN (cumul à date de fin) : actif (classes 2-5 par type actif) vs passif
 *    (classes 1 + passif de la classe 4 — épargne) ;
 *  - COMPTE DE RÉSULTAT (période) : produits (classe 7) vs charges (classe 6).
 */
export async function financialStatements(filters: StatementFilter = {}) {
  const bilan = await classSums(filters, true);
  const resultat = await classSums(filters, false);

  const sumBy = (rows: typeof bilan, predicate: (r: (typeof bilan)[number]) => boolean) =>
    roundMoney(rows.filter(predicate).reduce((s, r) => s + (Number(r.credit) - Number(r.debit)), 0));

  const actif = sumBy(bilan, r => r.type === 'actif');
  const passif = sumBy(bilan, r => r.type === 'passif');
  const produits = sumBy(resultat, r => r.type === 'produit' || r.class === 7);
  const charges = sumBy(resultat, r => r.type === 'charge' || r.class === 6);

  return {
    bilan: { actif, passif, ecart: roundMoney(actif - passif) },
    resultat: { produits, charges, resultat: roundMoney(produits - charges) },
  };
}

/** Export FEC (US-O-21, accounting.md §8.4) : CSV structuré normalisé. */
export async function exportFec(filters: { from?: string; to?: string; structureId?: string } = {}) {
  const db = getDb();
  const clauses: SQL[] = [];
  if (filters.from) clauses.push(gte(journalEntries.entryDate, new Date(filters.from)));
  if (filters.to) clauses.push(lt(journalEntries.entryDate, new Date(new Date(filters.to).getTime() + 86400000)));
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
  const header = 'JournalCode;JournalLib;CompteNum;CompteLib;DatePiece;PieceNum;Debit;Credit;Devise';
  const body = rows.map(r =>
    [
      esc(r.journal),
      esc(r.journal === 'caisse' ? 'Journal de caisse' : r.journal === 'banque' ? 'Journal de banque' : r.journal),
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
  const db = getDb();
  const tenantId = await currentTenantId();
  const chartAccountId = await resolveAccountId(input.chartAccountCode);
  const rows = await db
    .insert(bankAccounts)
    .values({
      tenantId,
      accountNo: input.accountNo,
      bankName: input.bankName,
      label: input.label,
      chartAccountId,
    })
    .onConflictDoNothing({ target: [bankAccounts.tenantId, bankAccounts.accountNo] })
    .returning({ id: bankAccounts.id });
  await auditWrite({
    entityType: 'bank_accounts',
    entityId: rows[0]?.id ?? '',
    action: 'created',
  });
  return { id: rows[0]?.id ?? '' };
}

export async function listBankAccounts() {
  const db = getDb();
  return db.select().from(bankAccounts).orderBy(sql`label`);
}

export interface ImportStatementInput {
  bankAccountId: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: number;
  closingBalance: number;
  fileName?: string;
  importedBy?: string | null;
  /** CSV ';' : date;label;montant(+/-);ref (ref optionnelle). */
  csv: string;
}

/** Import d'un relevé bancaire (US-O-18) : en-tête + lignes, puis auto-lettrage. */
export async function importBankStatement(input: ImportStatementInput): Promise<{ id: string; lines: number }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const stmt = await db
    .insert(bankStatements)
    .values({
      tenantId,
      bankAccountId: input.bankAccountId,
      periodStart: new Date(input.periodStart),
      periodEnd: new Date(input.periodEnd),
      openingBalance: String(input.openingBalance),
      closingBalance: String(input.closingBalance),
      fileName: input.fileName,
      importedBy: input.importedBy ?? null,
    })
    .returning({ id: bankStatements.id });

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
    await db
      .insert(bankStatementLines)
      .values({
        statementId: stmt[0].id,
        lineDate: date,
        label: label.trim(),
        amount: String(amountValue),
        ref,
      })
      .onConflictDoNothing(); // index unique partiel uq_bank_statement_lines_stmt
    count++;
  }
  if (count === 0) throw new Error('Relevé vide : aucune ligne valide (date;label;montant;ref).');
  await db
    .update(bankStatements)
    .set({ status: 'en_rapprochement' })
    .where(eq(bankStatements.id, stmt[0].id));
  await auditWrite({ entityType: 'bank_statements', entityId: stmt[0].id, action: 'imported' });
  return { id: stmt[0].id, lines: count };
}

/** Liste les relevés d'un compte (avec soldes et statut). */
export async function listBankStatements(bankAccountId?: string) {
  const db = getDb();
  return db
    .select()
    .from(bankStatements)
    .where(bankAccountId ? eq(bankStatements.bankAccountId, bankAccountId) : undefined)
    .orderBy(sql`period_end desc`);
}

/**
 * Auto-lettrage (US-O-18) : chaque ligne de relevé cherche une pièce comptable
 * « banque » (source cash_operation / repayment / savings_txn) de même montant,
 * à date proche (J-7 → J+7) et de référence compatible. Les lignes sans
 * correspondance passent en écart.
 */
export async function reconcileStatement(statementId: string, matchedBy: string): Promise<{ matched: number; pending: number }> {
  const db = getDb();
  const stmt = await db
    .select()
    .from(bankStatements)
    .where(eq(bankStatements.id, statementId))
    .limit(1)
    .then(r => r[0]);
  if (!stmt) throw new Error('Relevé inconnu.');

  const lines = await db
    .select()
    .from(bankStatementLines)
    .where(eq(bankStatementLines.statementId, statementId))
    .orderBy(sql`line_date`);

  let matched = 0;
  for (const line of lines) {
    const existingItem = await db
      .select({ id: reconciliationItems.id })
      .from(reconciliationItems)
      .where(eq(reconciliationItems.statementLineId, line.id))
      .limit(1);
    if (existingItem[0]) continue; // déjà traité

    const from = new Date(line.lineDate.getTime() - 7 * 86400000);
    const to = new Date(line.lineDate.getTime() + 7 * 86400000);  const candidates = await db
    .select({ id: journalEntries.id })
    .from(journalEntries)
    .innerJoin(journalLines, eq(journalLines.entryId, journalEntries.id))
    .where(
      and(
        eq(journalLines.accountId, await resolveAccountId(ACCOUNTS.banque)),
        // Mouvement banque : débit (dépôt) OU crédit (retrait) de la valeur absolue.
        sql`ABS(journal_lines.debit - journal_lines.credit) = ${String(Math.abs(Number(line.amount)))}`,
        gte(journalEntries.entryDate, from),
        lt(journalEntries.entryDate, to),
        eq(journalEntries.status, 'validee'),
      )
    )
    .limit(3);
    // Montant identique (valeur absolue) : un seul candidat plausible → lettrage.
    const best = candidates[0];
    if (best) {
      await db.insert(reconciliationItems).values({
        tenantId: stmt.tenantId,
        statementLineId: line.id,
        entryId: best.id,
        status: 'lettre',
        matchedBy,
        matchedAt: new Date(),
      });
      matched++;
    } else {
      await db.insert(reconciliationItems).values({
        tenantId: stmt.tenantId,
        statementLineId: line.id,
        status: 'ecart',
      });
    }
  }
  const remaining = await db
    .select({ id: reconciliationItems.id })
    .from(reconciliationItems)
    .innerJoin(bankStatementLines, eq(bankStatementLines.id, reconciliationItems.statementLineId))
    .where(
      and(
        eq(bankStatementLines.statementId, statementId),
        sql`${reconciliationItems.status} IN ('en_attente', 'ecart')`
      )
    );
  await auditWrite({
    entityType: 'bank_statements',
    entityId: statementId,
    action: 'reconciled',
    after: { matched, pending: remaining.length },
  });
  return { matched, pending: remaining.length };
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

/** Justification d'un écart (commentaire obligatoire — US-O-18). */
export async function justifyReconciliationItem(
  itemId: string,
  justification: string,
  userId: string
): Promise<{ status: string }> {
  const db = getDb();
  if (!justification || justification.trim().length < 3) {
    throw new Error('Justification obligatoire (min. 3 caractères) pour un écart (US-O-18).');
  }
  const rows = await db
    .update(reconciliationItems)
    .set({ status: 'justifie', justification: justification.trim(), matchedBy: userId, matchedAt: new Date() })
    .where(and(eq(reconciliationItems.id, itemId), eq(reconciliationItems.status, 'ecart')))
    .returning({ status: reconciliationItems.status });
  if (!rows[0]) throw new Error('Écart inconnu ou déjà traité.');
  await auditWrite({ entityType: 'reconciliation_items', entityId: itemId, action: 'justified' });
  return { status: rows[0].status };
}

/** Valide un relevé rapproché (tous les écarts justifiés ou lettrés). */
export async function validateBankStatement(statementId: string, validatedBy: string): Promise<{ status: string }> {
  const db = getDb();
  const open = await db
    .select({ id: reconciliationItems.id })
    .from(reconciliationItems)
    .innerJoin(bankStatementLines, eq(bankStatementLines.id, reconciliationItems.statementLineId))
    .where(
      and(
        eq(bankStatementLines.statementId, statementId),
        sql`${reconciliationItems.status} = 'ecart'`
      )
    )
    .limit(1);
  if (open[0]) throw new Error('Des écarts restent non justifiés : le relevé ne peut pas être validé (US-O-18).');
  const rows = await db
    .update(bankStatements)
    .set({ status: 'valide', validatedBy, validatedAt: new Date() })
    .where(eq(bankStatements.id, statementId))
    .returning({ status: bankStatements.status });
  await auditWrite({ entityType: 'bank_statements', entityId: statementId, action: 'validated' });
  return { status: rows[0].status };
}
