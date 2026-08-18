// Client demandes de crédit (back-office) — branchement de /bo/demandes sur
// /api/v1/credits/applications (credits.controller.ts, credits.lire).
import { apiFetch } from './api';

export interface ApiApplication {
  id: string;
  status: string;
  amount: string | number;
  duration: number;
  submittedAt: string;
  clientName: string | null;
  productName: string | null;
}

export async function fetchApplications(): Promise<ApiApplication[]> {
  const res = await apiFetch<{ applications: ApiApplication[] }>('/api/v1/credits/applications');
  return res.applications;
}

export interface ApiContract {
  id: string;
  contractNo: string;
  clientName: string | null;
  amount: number;
  interestRate: number | null;
  status: string;
  issuedAt: string | null;
  nextDueDate: string | null;
  nextAmount: number | null;
  remaining: number;
}

export interface ApiContractsSummary {
  active: number;
  outstanding: number;
  avgRate: number | null;
  late: number;
}

/** Contrats + agrégats portefeuille (SC-BO-10/13) — credits.lire. */
export async function fetchContracts(): Promise<{ contracts: ApiContract[]; summary: ApiContractsSummary }> {
  return apiFetch<{ contracts: ApiContract[]; summary: ApiContractsSummary }>('/api/v1/credits/contracts');
}
