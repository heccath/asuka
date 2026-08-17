// Client remboursements (back-office) — branchement de /bo/remboursements sur
// /api/v1/repayments (repayments.controller, remboursements.lire).
import { apiFetch } from './api';

export interface ApiRepayment {
  id: string;
  contractId: string;
  contractNo: string | null;
  amount: number;
  channel: string;
  lateInterest: number;
  createdAt: string;
}

export async function fetchRepayments(): Promise<ApiRepayment[]> {
  const res = await apiFetch<{ repayments: ApiRepayment[] }>('/api/v1/repayments');
  return res.repayments;
}
