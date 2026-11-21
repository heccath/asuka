// Client contentieux, rééchelonnement, radiation et fin de cycle — routes de
// litigation.controller.ts (/api/v1/collections/*). Lecture : recouvrement.lire ;
// écriture : recouvrement.executer.
import { apiFetch } from './api';

const BASE = '/api/v1/collections';

function post<T>(path: string, body: unknown = {}): Promise<T> {
  return apiFetch<T>(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) });
}

// --- Contentieux -----------------------------------------------------------

export interface LitigationCaseRow {
  id: string;
  contractId: string;
  contractNo: string;
  openedAt: string;
  status: string;
  totalCosts: string;
  recovered: string;
}

export interface LitigationEvent {
  id: string;
  eventType: string;
  description: string | null;
  amount: string | null;
  eventAt: string;
}

export interface LitigationCost {
  id: string;
  costType: string;
  amount: string;
  imputation: string;
}

export interface LitigationGuarantee {
  id: string;
  type: string;
  description: string | null;
  valuation: string | null;
  status: string;
  realization: Record<string, unknown> | null;
}

export interface LitigationCaseDetail extends Omit<LitigationCaseRow, 'contractNo'> {
  events: LitigationEvent[];
  costs: LitigationCost[];
  guarantees: LitigationGuarantee[];
  contract: { contractNo: string; status: string; amount: string | null } | null;
  balance: number;
}

export async function fetchLitigationCases(): Promise<LitigationCaseRow[]> {
  return (await apiFetch<{ cases: LitigationCaseRow[] }>(`${BASE}/litigation`)).cases;
}

export async function fetchLitigationCase(id: string): Promise<LitigationCaseDetail> {
  return (await apiFetch<{ case: LitigationCaseDetail }>(`${BASE}/litigation/${id}`)).case;
}

export async function openLitigationCaseApi(contractId: string, openingCost = 0) {
  return (
    await post<{ case: { id: string; status: string } }>('/litigation', {
      contractId,
      openingCost,
    })
  ).case;
}

export async function addLitigationEventApi(
  caseId: string,
  input: { eventType: string; description?: string; amount?: number }
) {
  return post(`/litigation/${caseId}/events`, input);
}

export async function addLitigationCostApi(
  caseId: string,
  input: { costType: string; amount: number; imputation: 'client' | 'imf' }
) {
  return post(`/litigation/${caseId}/costs`, input);
}

export async function realizeGuaranteeApi(
  guaranteeId: string,
  input: { disposalValue: number; soldTo?: string }
) {
  return post(`/guarantees/${guaranteeId}/realize`, input);
}

// --- Rééchelonnement -----------------------------------------------------------

export interface ReschedulingRow {
  id: string;
  contractId: string;
  contractNo: string;
  downPayment: string;
  status: 'demandee' | 'approuvee' | 'refusee';
  counter: number;
  createdAt: string;
}

export async function fetchReschedulings(): Promise<ReschedulingRow[]> {
  return (await apiFetch<{ reschedulings: ReschedulingRow[] }>(`${BASE}/reschedulings`))
    .reschedulings;
}

export async function requestReschedulingApi(contractId: string, downPayment: number) {
  return post('/reschedulings', { contractId, downPayment });
}

export async function approveReschedulingApi(id: string) {
  return post(`/reschedulings/${id}/approve`);
}

// --- Radiation -----------------------------------------------------------------

export interface WriteOffRow {
  id: string;
  contractId: string;
  contractNo: string;
  amount: string;
  status: 'proposee' | 'validee' | 'rejetee';
  reason: string | null;
  offBalanceSince: string | null;
  postWriteoffRecovered: string;
  createdAt: string;
}

export interface WriteOffApprover {
  id: string;
  name: string;
}

export async function fetchWriteOffs(): Promise<WriteOffRow[]> {
  return (await apiFetch<{ writeoffs: WriteOffRow[] }>(`${BASE}/writeoffs`)).writeoffs;
}

export async function fetchWriteOffApprovers(): Promise<WriteOffApprover[]> {
  return (await apiFetch<{ approvers: WriteOffApprover[] }>(`${BASE}/writeoffs/approvers`))
    .approvers;
}

export async function proposeWriteOffApi(input: {
  contractId: string;
  amount: number;
  reason: string;
}) {
  return post('/writeoffs', input);
}

/** Envoie le code OTP au second approbateur (il le communique de vive voix). */
export async function sendWriteOffOtpApi(id: string, secondApprover: string) {
  return post<{ expiresIn: number }>(`/writeoffs/${id}/otp`, { secondApprover });
}

export async function approveWriteOffApi(
  id: string,
  input: { secondApprover: string; otpCode: string }
) {
  return post(`/writeoffs/${id}/approve`, input);
}

export async function rejectWriteOffApi(id: string, reason: string) {
  return post(`/writeoffs/${id}/reject`, { reason });
}

export async function recoverWriteOffApi(id: string, amount: number) {
  return post(`/writeoffs/${id}/recover`, { amount });
}

// --- Fin de cycle et historique ----------------------------------------------------

export async function closeContractApi(contractId: string) {
  return post(`/contracts/${contractId}/close`);
}

export async function closeClientRelationApi(clientId: string) {
  return post(`/clients/${clientId}/close`);
}

export interface ClientHistory {
  client: { id: string; firstName: string | null; lastName: string | null; status: string };
  contracts: {
    id: string;
    contractNo: string;
    status: string;
    amount: string | null;
    issuedAt: string | null;
    maturityDate: string | null;
  }[];
  collections: { id: string; actionType: string; result: string | null; executedAt: string }[];
  writeOffs: { id: string; amount: string; status: string; offBalanceSince: string | null }[];
}

export async function fetchClientHistory(clientId: string): Promise<ClientHistory> {
  return (await apiFetch<{ history: ClientHistory }>(`${BASE}/clients/${clientId}/history`))
    .history;
}

export interface CollectionKpis {
  encours: number;
  par30: number;
  par90: number;
  avgAgeDays: number;
  recoveryRate: number;
}

export async function fetchCollectionKpis(): Promise<CollectionKpis> {
  return (await apiFetch<{ kpis: CollectionKpis }>(`${BASE}/kpis`)).kpis;
}
