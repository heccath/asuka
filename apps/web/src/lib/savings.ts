// Client épargne (P3) — branchement de /bo/epargne sur /api/v1/savings/accounts.
// Gates serveur : epargne.lire / epargne.executer.
import { apiFetch } from './api';

export interface ApiSavingsAccount {
  id: string;
  accountNo: string;
  balance: string;
  blockedAmount: string;
  status: string;
  clientId: string;
  clientName: string;
}

export async function fetchSavingsAccounts(): Promise<ApiSavingsAccount[]> {
  const res = await apiFetch<{ accounts: ApiSavingsAccount[] }>('/api/v1/savings/accounts');
  return res.accounts;
}

export async function withdrawSavingsApi(
  accountId: string,
  amount: number,
  channel = 'guichet'
): Promise<{ id: string; type: string; amount: number }> {
  const res = await apiFetch<{ transaction: { id: string; type: string; amount: number } }>(
    `/api/v1/savings/accounts/${accountId}/withdraw`,
    { method: 'POST', body: JSON.stringify({ amount, channel }) }
  );
  return res.transaction;
}
