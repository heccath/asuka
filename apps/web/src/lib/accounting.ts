// Client comptabilité (back-office) — /api/v1/accounting : journal, saisie
// manuelle, contre-passation, grand livre, états, FEC, rapprochement bancaire,
// clôtures, immobilisations, provisions. Permissions : comptabilite.lire /
// creer / modifier / exporter (garde-fous métier portés par l'API).
import { API_URL, ApiError, apiFetch } from './api';
import { getToken } from './session';

const BASE = '/api/v1/accounting';

function qs(params: Record<string, string | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : '';
}

function post<T>(path: string, body?: unknown): Promise<T> {
  return apiFetch<T>(`${BASE}${path}`, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  });
}

// --- Balance, journal ------------------------------------------------------
export interface ApiBalanceRow {
  code: string;
  label: string;
  type: string;
  debit: number;
  credit: number;
  soldeDebiteur: number;
  soldeCrediteur: number;
}

export interface ApiBalance {
  accounts: ApiBalanceRow[];
  totalDebit: number;
  totalCredit: number;
  balanced: boolean;
}

export interface Period {
  from?: string;
  to?: string;
}

export async function fetchBalance(period: Period = {}): Promise<ApiBalance> {
  return apiFetch<ApiBalance>(`${BASE}/balance${qs({ ...period })}`);
}

export interface ApiJournalLine {
  accountCode: string;
  accountLabel: string;
  debit: string;
  credit: string;
}

export interface ApiJournalEntry {
  id: string;
  journal: string;
  entryNo: string;
  entryDate: string;
  sourceType: string | null;
  status: string;
  totalDebit?: number;
  totalCredit?: number;
  lines?: ApiJournalLine[];
}

/** Totaux débit / crédit d'une pièce, calculés depuis ses lignes. */
export function entryTotals(lines: ApiJournalLine[] | undefined): {
  debit: number;
  credit: number;
} {
  let debit = 0;
  let credit = 0;
  for (const l of lines ?? []) {
    debit += Number(l.debit);
    credit += Number(l.credit);
  }
  return { debit, credit };
}

export async function fetchJournal(
  filter: Period & { journal?: string } = {}
): Promise<{ entries: ApiJournalEntry[] }> {
  return apiFetch<{ entries: ApiJournalEntry[] }>(`${BASE}/journal${qs({ ...filter })}`);
}

export async function fetchEntry(id: string): Promise<ApiJournalEntry> {
  const res = await apiFetch<{ entry: ApiJournalEntry }>(`${BASE}/entries/${id}`);
  return res.entry;
}

export interface ChartAccount {
  code: string;
  label: string;
  type: string;
  class: number;
}

export async function fetchChart(): Promise<ChartAccount[]> {
  const res = await apiFetch<{ accounts: ChartAccount[] }>(`${BASE}/chart`);
  return res.accounts;
}

// --- Saisie manuelle -------------------------------------------------------
export interface ManualLine {
  accountCode: string;
  debit?: number;
  credit?: number;
}

/** Contrôle local d'une saisie : équilibre et lignes valides (l'API refait les mêmes contrôles). */
export function checkManualEntry(lines: ManualLine[]): {
  debit: number;
  credit: number;
  ok: boolean;
  message: string | null;
} {
  const valid = lines.filter(l => l.accountCode);
  const debit = Math.round(valid.reduce((s, l) => s + (l.debit ?? 0), 0) * 100) / 100;
  const credit = Math.round(valid.reduce((s, l) => s + (l.credit ?? 0), 0) * 100) / 100;
  if (valid.length < 2)
    return { debit, credit, ok: false, message: 'Au moins deux lignes sont requises.' };
  if (valid.some(l => (l.debit ?? 0) > 0 && (l.credit ?? 0) > 0))
    return {
      debit,
      credit,
      ok: false,
      message: 'Une ligne porte un débit ou un crédit, pas les deux.',
    };
  if (valid.some(l => !((l.debit ?? 0) > 0 || (l.credit ?? 0) > 0)))
    return { debit, credit, ok: false, message: 'Chaque ligne exige un montant positif.' };
  if (Math.abs(debit - credit) > 0.001)
    return {
      debit,
      credit,
      ok: false,
      message: `Pièce déséquilibrée : écart de ${Math.abs(debit - credit).toLocaleString('fr-FR')} FCFA.`,
    };
  return { debit, credit, ok: true, message: null };
}

export async function createManualEntryApi(input: {
  journal: string;
  entryDate: string;
  lines: ManualLine[];
}): Promise<{ id: string; entryNo: string; status: string }> {
  const res = await post<{ entry: { id: string; entryNo: string; status: string } }>(
    '/entries/manual',
    input
  );
  return res.entry;
}

export async function validateEntryApi(id: string): Promise<void> {
  await post(`/entries/${id}/validate`);
}

export async function reverseEntryApi(
  id: string,
  reason: string
): Promise<{ id: string; entryNo: string }> {
  const res = await post<{ reversal: { id: string; entryNo: string } }>(`/entries/${id}/reverse`, {
    reason,
  });
  return res.reversal;
}

// --- Grand livre, états, FEC ----------------------------------------------
export interface ApiLedger {
  account: { code: string; label: string; type: string };
  lines: { entryId: string; entryNo: string; entryDate: string; debit: string; credit: string }[];
  totalDebit: number;
  totalCredit: number;
  balance: number;
}

export async function fetchLedger(code: string, period: Period = {}): Promise<ApiLedger> {
  return apiFetch<ApiLedger>(`${BASE}/ledger${qs({ code, ...period })}`);
}

export interface ApiStatements {
  bilan: { actif: number; passif: number; ecart: number };
  resultat: { produits: number; charges: number; resultat: number };
}

export async function fetchStatements(period: Period = {}): Promise<ApiStatements> {
  return apiFetch<ApiStatements>(`${BASE}/statements${qs({ ...period })}`);
}

/** Télécharge le FEC (CSV) — appel authentifié, retourne le texte brut. */
export async function fetchFecCsv(period: Period = {}): Promise<string> {
  const token = getToken();
  const res = await fetch(`${API_URL}${BASE}/fec.csv${qs({ ...period })}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let message = `Export FEC refusé (${res.status}).`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      // corps non JSON
    }
    throw new ApiError(res.status, 'error', message);
  }
  return res.text();
}

// --- Banque et rapprochement ----------------------------------------------
export interface ApiBankAccount {
  id: string;
  accountNo: string;
  bankName: string;
  label: string;
}

export interface ApiBankStatement {
  id: string;
  bankAccountId: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: string;
  closingBalance: string;
  status: string;
  fileName: string | null;
}

export interface ApiReconItem {
  id: string;
  lineDate: string;
  label: string;
  amount: string;
  ref: string | null;
  status: string;
  justification: string | null;
  entryId: string | null;
}

export async function fetchBankAccounts(): Promise<ApiBankAccount[]> {
  const res = await apiFetch<{ accounts: ApiBankAccount[] }>(`${BASE}/bank-accounts`);
  return res.accounts;
}

export async function createBankAccountApi(input: {
  accountNo: string;
  bankName: string;
  label: string;
  chartAccountCode: string;
}): Promise<void> {
  await post('/bank-accounts', input);
}

export async function fetchBankStatements(bankAccountId?: string): Promise<ApiBankStatement[]> {
  const res = await apiFetch<{ statements: ApiBankStatement[] }>(
    `${BASE}/bank-statements${qs({ bankAccountId })}`
  );
  return res.statements;
}

export async function importBankStatementApi(input: {
  bankAccountId: string;
  periodStart: string;
  periodEnd: string;
  openingBalance: number;
  closingBalance: number;
  fileName?: string;
  csv: string;
}): Promise<{ id: string; lines: number }> {
  const res = await post<{ statement: { id: string; lines: number } }>('/bank-statements', input);
  return res.statement;
}

export async function reconcileStatementApi(
  id: string
): Promise<{ matched: number; pending: number }> {
  return post(`/bank-statements/${id}/reconcile`);
}

export async function fetchReconciliation(id: string): Promise<ApiReconItem[]> {
  const res = await apiFetch<{ items: ApiReconItem[] }>(`${BASE}/bank-statements/${id}/recon`);
  return res.items;
}

export async function justifyReconciliationApi(id: string, justification: string): Promise<void> {
  await post(`/reconciliations/${id}/justify`, { justification });
}

export async function validateStatementApi(id: string): Promise<void> {
  await post(`/bank-statements/${id}/validate`);
}

// --- Clôtures --------------------------------------------------------------
export interface ApiPeriod {
  id: string;
  year: number;
  month: number | null;
  status: 'ouverte' | 'cloturee' | 'rouverte' | 'verrouillee';
  reopenReason: string | null;
}

export async function fetchPeriods(): Promise<ApiPeriod[]> {
  const res = await apiFetch<{ periods: ApiPeriod[] }>(`${BASE}/periods`);
  return res.periods;
}

export async function closePeriodApi(year: number, month: number): Promise<void> {
  await post('/periods/close', { year, month });
}

export async function reopenPeriodApi(id: string, reason: string): Promise<void> {
  await post(`/periods/${id}/reopen`, { reason });
}

export async function closeYearApi(year: number): Promise<void> {
  await post(`/year/${year}/close`);
}

// --- Immobilisations -------------------------------------------------------
export interface ApiAsset {
  id: string;
  name: string;
  acquisitionValue: string;
  acquisitionDate: string;
  depreciationMode: string;
  usefulLife: number;
  netBookValue: string;
  status: string;
  disposalDate: string | null;
  disposalValue: string | null;
  soldTo: string | null;
}

export async function fetchAssets(): Promise<ApiAsset[]> {
  const res = await apiFetch<{ assets: ApiAsset[] }>(`${BASE}/assets`);
  return res.assets;
}

export async function createAssetApi(input: {
  name: string;
  acquisitionValue: number;
  acquisitionDate?: string;
  depreciationMode: 'lineaire' | 'degressif';
  usefulLifeMonths: number;
}): Promise<void> {
  await post('/assets', input);
}

export async function depreciateApi(period: string): Promise<{ count: number }> {
  const res = await post<{ result: { count: number } }>('/assets/depreciate', { period });
  return res.result;
}

export async function disposeAssetApi(
  id: string,
  input: { disposalDate: string; disposalValue: number; soldTo?: string }
): Promise<void> {
  await post(`/assets/${id}/dispose`, input);
}

// --- Provisions ------------------------------------------------------------
export interface ApiProvision {
  id: string;
  period: string;
  category: string;
  rate: string;
  baseAmount: string;
  provisionAmount: string;
  status: string;
  justification: string | null;
}

export async function fetchProvisions(period?: string): Promise<ApiProvision[]> {
  const res = await apiFetch<{ provisions: ApiProvision[] }>(`${BASE}/provisions${qs({ period })}`);
  return res.provisions;
}

export async function computeProvisionsApi(period: string): Promise<void> {
  await post('/provisions/compute', { period });
}

export async function validateProvisionsApi(period: string): Promise<void> {
  await post('/provisions/validate', { period });
}

export async function adjustProvisionApi(
  id: string,
  rate: number,
  justification: string
): Promise<void> {
  await post(`/provisions/${id}/adjust`, { rate, justification });
}

/** Premier jour du mois (AAAA-MM-01) attendu par l'API pour les calculs mensuels. */
export function monthStart(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}
