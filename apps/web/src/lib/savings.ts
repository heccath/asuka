// Client épargne (plan-finalisation D2) — /api/v1/savings/* et
// /api/v1/savings/deposit|transfer (repayments.controller).
// Gates serveur : epargne.lire / creer (ouverture, dépôt) / executer (retrait,
// transfert, blocage, clôture, intérêts).
import { apiFetch } from './api';

export type SavingsChannel = 'guichet' | 'mobile_money' | 'carte' | 'virement';

export interface ApiSavingsAccount {
  id: string;
  accountNo: string;
  balance: string;
  blockedAmount: string;
  status: string;
  clientId: string;
  clientName: string;
  productId?: string;
  productName?: string | null;
  interestRate?: string | null;
  createdAt?: string;
  closedAt?: string | null;
  closeReason?: string | null;
}

export interface ApiSavingsTransaction {
  id: string;
  type: 'depot' | 'retrait' | 'interets_crediteurs' | 'transfert';
  amount: string;
  channel: string;
  receiptRef: string | null;
  createdAt: string;
}

export interface ApiSavingsEvent {
  id: string;
  type: 'ouverture' | 'blocage' | 'deblocage' | 'cloture';
  amount: string;
  reason: string | null;
  createdAt: string;
}

export interface ApiSavingsProduct {
  id: string;
  code: string;
  name: string;
  annualRate: number | null;
  minBalance: number | null;
  minInitialDeposit: number | null;
}

export interface MovementResult {
  id: string;
  status: 'execute' | 'en_attente_double_validation';
  operationId?: string;
  receiptNo?: string | null;
}

const BASE = '/api/v1/savings';

function post<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body) });
}

export async function fetchSavingsAccounts(includeClosed = true): Promise<ApiSavingsAccount[]> {
  const res = await apiFetch<{ accounts: ApiSavingsAccount[] }>(
    `${BASE}/accounts${includeClosed ? '?status=tous' : ''}`
  );
  return res.accounts;
}

export async function fetchSavingsProducts(): Promise<ApiSavingsProduct[]> {
  const res = await apiFetch<{ products: ApiSavingsProduct[] }>(`${BASE}/products`);
  return res.products;
}

export async function fetchSavingsTransactions(
  accountId: string
): Promise<ApiSavingsTransaction[]> {
  const res = await apiFetch<{ transactions: ApiSavingsTransaction[] }>(
    `${BASE}/accounts/${accountId}/transactions`
  );
  return res.transactions;
}

export async function fetchSavingsEvents(accountId: string): Promise<ApiSavingsEvent[]> {
  const res = await apiFetch<{ events: ApiSavingsEvent[] }>(`${BASE}/accounts/${accountId}/events`);
  return res.events;
}

export interface OpenSavingsInput {
  clientId: string;
  productId: string;
  initialDeposit?: number;
  channel?: SavingsChannel;
  registerId?: string;
}

export async function openSavingsAccountApi(
  input: OpenSavingsInput
): Promise<{ id: string; accountNo: string; deposit?: MovementResult }> {
  const res = await post<{ account: { id: string; accountNo: string; deposit?: MovementResult } }>(
    `${BASE}/accounts`,
    input
  );
  return res.account;
}

export async function withdrawSavingsApi(
  accountId: string,
  amount: number,
  channel: SavingsChannel = 'guichet',
  registerId?: string
): Promise<{ id: string; type: string; amount: number; status?: string; operationId?: string }> {
  const res = await post<{
    transaction: {
      id: string;
      type: string;
      amount: number;
      status?: string;
      operationId?: string;
    };
  }>(`${BASE}/accounts/${accountId}/withdraw`, { amount, channel, registerId });
  return res.transaction;
}

export async function depositSavingsApi(
  accountId: string,
  amount: number,
  channel: SavingsChannel = 'guichet',
  registerId?: string
): Promise<MovementResult> {
  const res = await post<{ deposit: MovementResult }>(`${BASE}/deposit`, {
    accountId,
    amount,
    channel,
    registerId,
  });
  return res.deposit;
}

export async function transferSavingsApi(input: {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  fee: number;
}): Promise<{ id: string; status: string }> {
  const res = await post<{ transfer: { id: string; status: string } }>(
    '/api/v1/savings/transfer',
    input
  );
  return res.transfer;
}

export async function blockSavingsApi(
  accountId: string,
  amount: number,
  reason: string
): Promise<{ blockedAmount: number }> {
  const res = await post<{ account: { blockedAmount: number } }>(
    `${BASE}/accounts/${accountId}/block`,
    { amount, reason }
  );
  return res.account;
}

export async function unblockSavingsApi(
  accountId: string,
  amount: number,
  reason: string
): Promise<{ blockedAmount: number }> {
  const res = await post<{ account: { blockedAmount: number } }>(
    `${BASE}/accounts/${accountId}/unblock`,
    { amount, reason }
  );
  return res.account;
}

export async function closeSavingsApi(
  accountId: string,
  reason: string,
  payout?: { channel: SavingsChannel; registerId?: string }
): Promise<{ id: string; status: string; paidOut: number }> {
  const res = await post<{ account: { id: string; status: string; paidOut: number } }>(
    `${BASE}/accounts/${accountId}/close`,
    { reason, payout }
  );
  return res.account;
}

export async function validateSavingsOperationApi(
  operationId: string,
  otpCode: string,
  counterpartUser?: string
): Promise<MovementResult> {
  const res = await post<{ operation: MovementResult }>(
    `${BASE}/operations/${operationId}/validate`,
    { otpCode, counterpartUser }
  );
  return res.operation;
}

export async function runSavingsInterestApi(
  asOf?: string
): Promise<{ accounts: number; total: number }> {
  const res = await post<{ interest: { accounts: number; total: number } }>(
    `${BASE}/interest/run`,
    asOf ? { asOf } : {}
  );
  return res.interest;
}

/** Un mouvement d'épargne, vue calendrier (API /savings/calendar). */
export interface ApiSavingsCalendarItem {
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

/** Mouvements d'épargne entre deux dates (AAAA-MM-JJ, bornes incluses). */
export async function fetchSavingsCalendar(
  from: string,
  to: string
): Promise<ApiSavingsCalendarItem[]> {
  const res = await apiFetch<{ movements: ApiSavingsCalendarItem[] }>(
    `/api/v1/savings/calendar?from=${from}&to=${to}`
  );
  return res.movements;
}
