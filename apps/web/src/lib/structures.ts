// Client structures (Phases S1-S3 — plan-structures-agences.md) : liste des
// structures visibles, CRUD, fermeture et rattachement de membres. Gates
// serveur : parametrage.lire / parametrage.configurer.
import { apiFetch } from './api';

export interface ApiStructure {
  id: string;
  parentId: string | null;
  type: string;
  name: string;
  zone: string | null;
  active: boolean;
}

export async function fetchStructures(): Promise<ApiStructure[]> {
  const res = await apiFetch<{ structures: ApiStructure[] }>('/api/v1/structures');
  return res.structures;
}

export async function createStructureApi(input: {
  name: string;
  type: string;
  zone?: string;
  parentId?: string | null;
}): Promise<ApiStructure> {
  const res = await apiFetch<{ structure: ApiStructure }>('/api/v1/structures', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.structure;
}

export async function updateStructureApi(
  id: string,
  input: { name?: string; type?: string; zone?: string; parentId?: string | null }
): Promise<ApiStructure> {
  const res = await apiFetch<{ structure: ApiStructure }>(`/api/v1/structures/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return res.structure;
}

export async function setStructureStatusApi(
  id: string,
  status: 'actif' | 'fermee',
  motif?: string
): Promise<ApiStructure> {
  const res = await apiFetch<{ structure: ApiStructure }>(`/api/v1/structures/${id}/status`, {
    method: 'POST',
    body: JSON.stringify({ status, motif }),
  });
  return res.structure;
}

export async function attachMemberApi(structureId: string, userId: string): Promise<void> {
  await apiFetch(`/api/v1/structures/${structureId}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

/** Utilisateurs du tenant (gate utilisateurs.lire) — pour le transfert S5.2. */
export interface ApiTenantUser {
  id: string;
  email: string | null;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  structureId?: string | null;
  structure: string | null;
  roles: string[];
  status: string;
}

export async function fetchTenantUsers(): Promise<ApiTenantUser[]> {
  const res = await apiFetch<{ users: ApiTenantUser[] }>('/api/v1/portal/users');
  return res.users;
}
