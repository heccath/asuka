// Client utilisateurs plateforme (Phase E3) — branchement de /pf/utilisateurs
// sur /api/v1/platform/users (migration 0019, functions SECURITY DEFINER).
// Gate serveur : jeton plateforme (lvl). Mode démo : état local côté page.
import { apiFetch } from './api';

export interface ApiPlatformUser {
  id: string;
  email: string;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  level: string;
  status: string;
  tenantId: string | null;
  tenantCode: string | null;
  roleCodes: string[];
}

export async function fetchPlatformUsers(): Promise<ApiPlatformUser[]> {
  const res = await apiFetch<{ users: ApiPlatformUser[] }>('/api/v1/platform/users');
  return res.users;
}

export async function createPlatformUserApi(input: {
  email: string;
  firstName?: string;
  lastName?: string;
  password?: string;
  roleCode: string;
}): Promise<{ id: string }> {
  const res = await apiFetch<{ user: { id: string } }>('/api/v1/platform/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return { id: res.user.id };
}

export async function disablePlatformUserApi(id: string, motif: string): Promise<void> {
  await apiFetch<{ user: { id: string; status: string } }>(`/api/v1/platform/users/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ motif }),
  });
}
