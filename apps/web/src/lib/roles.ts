// Client rôles & permissions (P4) — branchement de /bo/roles sur /api/v1/roles.
// Gates serveur : roles.lire / roles.modifier.
import { apiFetch } from './api';

export interface ApiRole {
  id: string;
  code: string;
  name: string;
  isTemplate: boolean;
  parentId: string | null;
  permissions: { module: string; action: string }[];
  members: number;
}

export async function fetchRoles(): Promise<ApiRole[]> {
  const res = await apiFetch<{ roles: ApiRole[] }>('/api/v1/roles');
  return res.roles;
}

export async function createRoleApi(input: { code: string; name: string }): Promise<{ id: string }> {
  const res = await apiFetch<{ role: { id: string; code: string; name: string } }>('/api/v1/roles', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return { id: res.role.id };
}

export async function renameRoleApi(id: string, name: string): Promise<void> {
  await apiFetch(`/api/v1/roles/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
}

export async function setRolePermissionsApi(
  id: string,
  permissions: { module: string; action: string }[]
): Promise<number> {
  const res = await apiFetch<{ updated: number }>(`/api/v1/roles/${id}/permissions`, {
    method: 'PUT',
    body: JSON.stringify({ permissions }),
  });
  return res.updated;
}

export async function deleteRoleApi(id: string): Promise<void> {
  await apiFetch(`/api/v1/roles/${id}`, { method: 'DELETE' });
}
