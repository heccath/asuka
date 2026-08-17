// Client comptabilité (back-office) — branchement de /bo/comptabilite sur
// /api/v1/accounting (balance + journal, comptabilite.lire).
import { apiFetch } from './api';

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

export async function fetchBalance(): Promise<ApiBalance> {
  return apiFetch<ApiBalance>('/api/v1/accounting/balance');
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
  lines?: Array<{ accountCode: string; accountLabel: string; debit: string; credit: string }>;
}

export async function fetchJournal(): Promise<{ entries: ApiJournalEntry[] }> {
  return apiFetch<{ entries: ApiJournalEntry[] }>('/api/v1/accounting/journal');
}
