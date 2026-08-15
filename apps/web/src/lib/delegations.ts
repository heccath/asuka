// Client délégations (P5) — branchement sur /api/v1/delegations. Gate serveur :
// roles.lire / roles.modifier.
import { apiFetch } from './api';

export interface ApiDelegation {
  id: string;
  roleId: string;
  action: string;
  maxAmount: string;
}

export async function fetchDelegations(): Promise<ApiDelegation[]> {
  const res = await apiFetch<{ delegations: ApiDelegation[] }>('/api/v1/delegations');
  return res.delegations;
}

export async function upsertDelegationApi(input: {
  roleId: string;
  action: string;
  maxAmount: number | null;
}): Promise<void> {
  await apiFetch('/api/v1/delegations', {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}
