// Client utilisateurs du tenant (test direction) — branchement de
// /bo/utilisateurs sur l'API réelle /api/v1/portal/users/* :
//   GET    /api/v1/portal/users          (utilisateurs.lire)
//   POST   /api/v1/portal/users          (utilisateurs.configurer)
//   PATCH  /api/v1/portal/users/:id/status   (utilisateurs.configurer)
//   PATCH  /api/v1/portal/users/:id/roles    (utilisateurs.configurer)
// Le mode démo ne passe pas par ce client (état local côté page).
import { apiFetch } from './api';
export { fetchTenantUsers, type ApiTenantUser } from './structures';

export async function updateUserProfileApi(userId: string, input: {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}): Promise<void> {
  await apiFetch(`/api/v1/portal/users/${userId}/profile`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export interface TenantUserCreateInput {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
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

export async function setTenantUserStatusApi(id: string, status: 'actif' | 'desactive'): Promise<void> {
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
