// Client opérateurs (console plateforme) — branchement de /pf/operateurs sur
// /api/v1/platform/tenants (liste, détail, statut). Gate serveur : jeton
// plateforme. Mode démo : état local côté page.
import { apiFetch } from './api';

export interface ApiTenant {
  id: string;
  code: string;
  name: string;
  country: string;
  base_currency: string;
  status: string;
  users: number;
  products: number;
  structures: number;
  wizard_done: number;
  wizard_total: number;
  created_at: string;
}

export interface ApiTenantDetail {
  id?: string;
  code?: string;
  name?: string;
  status?: string;
  structures?: unknown[];
  wizard?: unknown[];
  products?: unknown[];
  [key: string]: unknown;
}

export async function fetchTenants(): Promise<ApiTenant[]> {
  const res = await apiFetch<{ tenants: ApiTenant[] }>('/api/v1/platform/tenants');
  return res.tenants;
}

export async function fetchTenantDetail(id: string): Promise<ApiTenantDetail> {
  const res = await apiFetch<{ tenant: ApiTenantDetail }>(`/api/v1/platform/tenants/${id}`);
  return res.tenant;
}

export async function updateTenantStatusApi(
  id: string,
  status: 'essai' | 'actif' | 'suspendu' | 'sortie'
): Promise<unknown> {
  return apiFetch(`/api/v1/platform/tenants/${id}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
}
