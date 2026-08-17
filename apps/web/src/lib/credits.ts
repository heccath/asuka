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
