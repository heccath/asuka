// Client tontines (P2) — branchement de /bo/tontines sur /api/v1/tontines.
// Gates serveur : tontines.lire / tontines.creer / tontines.executer.
import { apiFetch } from './api';

export interface ApiTontine {
  id: string;
  tenantId: string;
  name: string;
  type: string;
  periodicity: string;
  contribution: string;
  cycleLength: number;
  management: string;
  status: string;
  createdAt: string;
  members: number;
  sessions: number;
}

export async function fetchTontines(): Promise<ApiTontine[]> {
  const res = await apiFetch<{ tontines: ApiTontine[] }>('/api/v1/tontines');
  return res.tontines;
}

export async function createTontineApi(input: {
  name: string;
  contribution: number;
  cycleLength?: number;
  periodicity?: string;
  type?: string;
}): Promise<{ id: string; name: string; contribution: number; cycleLength: number }> {
  const res = await apiFetch<{ tontine: { id: string; name: string; contribution: number; cycleLength: number } }>(
    '/api/v1/tontines',
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.tontine;
}

export async function contributeTontineApi(
  tontineId: string,
  memberId: string,
  penalty = 0
): Promise<{ id: string; amount: number }> {
  const res = await apiFetch<{ contribution: { id: string; amount: number } }>(
    `/api/v1/tontines/${tontineId}/contributions`,
    { method: 'POST', body: JSON.stringify({ memberId, penalty }) }
  );
  return res.contribution;
}

export async function levyTontineApi(
  tontineId: string,
  sessionNo: number,
  winnerId?: string
): Promise<{ id: string; status: string; pot: string }> {
  const res = await apiFetch<{ session: { id: string; status: string; pot: string } }>(
    `/api/v1/tontines/${tontineId}/sessions/${sessionNo}/levy`,
    { method: 'POST', body: JSON.stringify({ winnerId }) }
  );
  return res.session;
}
