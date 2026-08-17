// Client prospects/clients (back-office) — branchement de /bo/prospects et
// /bo/clients sur GET /api/v1/prospects et GET /api/v1/clients (kyc.controller,
// prospects.lire / clients.lire).
import { apiFetch } from './api';

export interface ApiKycRow {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  kycStatus: string | null;
  structureName: string | null;
  createdAt: string;
}

export async function fetchProspects(): Promise<ApiKycRow[]> {
  const res = await apiFetch<{ prospects: ApiKycRow[] }>('/api/v1/prospects');
  return res.prospects;
}

export async function fetchClients(): Promise<ApiKycRow[]> {
  const res = await apiFetch<{ clients: ApiKycRow[] }>('/api/v1/clients');
  return res.clients;
}
