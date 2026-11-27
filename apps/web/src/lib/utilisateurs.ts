// Client utilisateurs du tenant (test direction) — branchement de
// /bo/utilisateurs sur l'API réelle /api/v1/portal/users/* :
//   GET    /api/v1/portal/users               (utilisateurs.lire)
//   GET    /api/v1/portal/users/pending       (utilisateurs.approuver)
//   POST   /api/v1/portal/users               (utilisateurs.configurer)
//   POST   /api/v1/portal/users/:id/approve   (utilisateurs.approuver)
//   POST   /api/v1/portal/users/:id/reject    (utilisateurs.approuver)
//   PATCH  /api/v1/portal/users/:id/status    (utilisateurs.configurer)
//   PATCH  /api/v1/portal/users/:id/roles     (utilisateurs.configurer)
// Le mode démo ne passe pas par ce client (état local côté page).
import { apiFetch } from './api';
import type { ApiTenantUser } from './structures';
export { fetchTenantUsers, type ApiTenantUser } from './structures';

export async function updateUserProfileApi(
  userId: string,
  input: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
  }
): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${userId}/profile`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/** Change l'agence ou le siège de rattachement (utilisateurs.configurer). */
export async function setUserStructureApi(userId: string, structureId: string): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${userId}/structure`, {
    method: 'PATCH',
    body: JSON.stringify({ structureId }),
  });
}

/** Comptes en attente d'approbation (BUG-3-002) — gate utilisateurs.approuver. */
export async function fetchPendingUsers(): Promise<ApiTenantUser[]> {
  const res = await apiFetch<{ users: ApiTenantUser[] }>('/api/v1/portal/users/pending');
  return res.users;
}

/** Approuve un compte en attente (double validation — utilisateurs.approuver). */
export async function approveTenantUserApi(userId: string): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${userId}/approve`, {
    method: 'POST',
    body: '{}',
  });
}

/** Refuse un compte en attente — motif obligatoire (utilisateurs.approuver). */
export async function rejectTenantUserApi(userId: string, motif: string): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${userId}/reject`, {
    method: 'POST',
    body: JSON.stringify({ motif }),
  });
}

export interface TenantUserCreateInput {
  email?: string;
  phone?: string;
  firstName: string;
  lastName: string;
  password?: string;
  structureId: string;
  roleCodes: string[];
}

export async function createTenantUserApi(input: TenantUserCreateInput): Promise<void> {
  await apiFetch('/api/v1/portal/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function setTenantUserStatusApi(
  id: string,
  status: 'actif' | 'desactive'
): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
}

export async function setTenantUserRolesApi(id: string, roleCodes: string[]): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${id}/roles`, {
    method: 'PATCH',
    body: JSON.stringify({ roleCodes }),
  });
}
