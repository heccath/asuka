// Client groupes solidaires (E2) — branchement de /bo/groupes sur l'API
// réelle /api/v1/groups/* (groups.controller.ts). Gates serveur :
// groupes.lire (liste/détail) / groupes.creer (constitution) /
// groupes.modifier (membre, clôture). Le mode démo ne passe pas par ce client.
import { apiFetch } from './api';

export interface ApiGroupMember {
  id: string;
  clientId: string;
  role: string | null;
  joinedAt: string;
  status: string;
  leftAt?: string | null;
  leftReason?: string | null;
  lastName: string;
  firstName: string;
  phone: string;
}

export interface ApiGroupCycle {
  id: string;
  cycleNo: number;
  startAt: string | null;
  endAt: string | null;
  amountTotal: string | null;
  status: string;
}

export interface ApiGroup {
  id: string;
  name: string;
  productId: string;
  status: string;
  members: number;
  createdAt: string;
}

export interface ApiGroupDetail extends ApiGroup {
  cycles: ApiGroupCycle[];
  memberRows: ApiGroupMember[];
}

export async function fetchGroups(): Promise<ApiGroup[]> {
  const data = await apiFetch<{ groups: ApiGroup[] }>('/api/v1/groups');
  return data.groups;
}

export async function fetchGroupDetail(id: string): Promise<ApiGroupDetail> {
  const data = await apiFetch<{ group: ApiGroupDetail }>(`/api/v1/groups/${id}`);
  return data.group;
}

export async function createGroupApi(input: {
  name: string;
  productId: string;
  members: Array<{ clientId: string; role?: string | null }>;
}): Promise<ApiGroup> {
  const data = await apiFetch<{ group: ApiGroup }>('/api/v1/groups', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.group;
}

export async function addGroupMemberApi(
  groupId: string,
  input: { clientId: string; role?: string | null }
): Promise<void> {
  await apiFetch(`/api/v1/groups/${groupId}/members`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function closeGroupApi(groupId: string): Promise<void> {
  await apiFetch(`/api/v1/groups/${groupId}/close`, { method: 'POST' });
}

export async function removeGroupMemberApi(
  groupId: string,
  clientId: string,
  reason: string
): Promise<void> {
  await apiFetch(`/api/v1/groups/${groupId}/members/${clientId}/remove`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export interface ApiGroupMemberEvent {
  id: string;
  clientId: string;
  event: 'ajout' | 'retrait';
  reason: string | null;
  role: string | null;
  at: string;
  lastName: string;
  firstName: string;
}

export async function fetchGroupHistory(groupId: string): Promise<ApiGroupMemberEvent[]> {
  const data = await apiFetch<{ history: ApiGroupMemberEvent[] }>(
    `/api/v1/groups/${groupId}/members/history`
  );
  return data.history;
}
