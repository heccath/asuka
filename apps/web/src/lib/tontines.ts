// Client tontines — branchement de /bo/tontines sur /api/v1/tontines.
// Gates serveur : tontines.lire / tontines.creer (constitution, membres, sessions)
// / tontines.executer (cotisations, défauts, levées, clôture).
import { apiFetch } from './api';

export interface ApiTontine {
  id: string;
  name: string;
  type: string;
  periodicity: string;
  contribution: string;
  cycleLength: number;
  management: string;
  status: string;
  penaltyAmount: string;
  graceDays: number;
  createdAt: string;
  members: number;
  sessions: number;
}

export interface ApiTontineMember {
  id: string;
  clientId: string;
  rotationOrder: number | null;
  status: string;
  lastName: string;
  firstName: string;
  phone: string;
}

export interface ApiTontineSession {
  id: string;
  sessionNo: number;
  date: string;
  status: string;
  potAmount: string | null;
  winnerId: string | null;
}

export interface ApiTontineContribution {
  id: string;
  sessionId: string;
  memberId: string;
  amount: string;
  penalty: string;
  status: 'payee' | 'defaut' | (string & Record<never, never>);
  late: boolean;
  paidAt: string | null;
  defaultReason: string | null;
}

export interface ApiTontineDetail {
  tontine: ApiTontine;
  members: ApiTontineMember[];
  sessions: ApiTontineSession[];
  contributions: ApiTontineContribution[];
}

const base = '/api/v1/tontines';
const post = <T>(path: string, body?: unknown): Promise<T> =>
  apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

export async function fetchTontines(): Promise<ApiTontine[]> {
  const res = await apiFetch<{ tontines: ApiTontine[] }>(base);
  return res.tontines;
}

export function fetchTontineDetail(id: string): Promise<ApiTontineDetail> {
  return apiFetch<ApiTontineDetail>(`${base}/${id}`);
}

export async function createTontineApi(input: {
  name: string;
  contribution: number;
  cycleLength?: number;
  periodicity?: string;
  type?: string;
  penaltyAmount?: number;
  graceDays?: number;
}): Promise<{ id: string; name: string; contribution: number; cycleLength: number }> {
  const res = await post<{
    tontine: { id: string; name: string; contribution: number; cycleLength: number };
  }>(base, input);
  return res.tontine;
}

export async function addTontineMemberApi(
  tontineId: string,
  clientId: string,
  rotationOrder?: number
): Promise<{ id: string; rotationOrder: number }> {
  const res = await post<{ member: { id: string; rotationOrder: number } }>(
    `${base}/${tontineId}/members`,
    { clientId, rotationOrder }
  );
  return res.member;
}

export function planTontineSessionsApi(
  tontineId: string,
  startDate?: string
): Promise<{ sessions: number; startDate: string }> {
  return post(`${base}/${tontineId}/sessions`, { startDate });
}

export async function contributeTontineApi(
  tontineId: string,
  input: { memberId: string; registerId: string; sessionNo?: number; penalty?: number }
): Promise<{ id: string; amount: number; penalty: number; late: boolean }> {
  const res = await post<{
    contribution: { id: string; amount: number; penalty: number; late: boolean };
  }>(`${base}/${tontineId}/contributions`, input);
  return res.contribution;
}

export function recordTontineDefaultApi(
  tontineId: string,
  sessionNo: number,
  input: { memberId: string; reason: string }
): Promise<{ default: { id: string } }> {
  return post(`${base}/${tontineId}/sessions/${sessionNo}/defaults`, input);
}

export async function levyTontineApi(
  tontineId: string,
  sessionNo: number,
  input: { registerId: string; note?: string; otpCode?: string; counterpartUser?: string }
): Promise<{ id: string; status: string; pot: string; winnerId: string }> {
  const res = await post<{
    session: { id: string; status: string; pot: string; winnerId: string };
  }>(`${base}/${tontineId}/sessions/${sessionNo}/levy`, input);
  return res.session;
}

export async function closeTontineCycleApi(tontineId: string): Promise<{ status: string }> {
  const res = await post<{ tontine: { status: string } }>(`${base}/${tontineId}/close`);
  return res.tontine;
}

/** Une session de tontine, vue calendrier (API /tontines/calendar). */
export interface ApiTontineCalendarItem {
  sessionId: string;
  tontineId: string;
  tontineName: string;
  sessionNo: number;
  date: string;
  status: string;
  contribution: string;
  potAmount: string | null;
  members: number;
  beneficiary: string | null;
}

/** Sessions de toutes les tontines entre deux dates (AAAA-MM-JJ, bornes incluses). */
export async function fetchTontineCalendar(
  from: string,
  to: string
): Promise<ApiTontineCalendarItem[]> {
  const res = await apiFetch<{ sessions: ApiTontineCalendarItem[] }>(
    `/api/v1/tontines/calendar?from=${from}&to=${to}`
  );
  return res.sessions;
}
