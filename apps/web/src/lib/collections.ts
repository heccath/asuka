// Client recouvrement (back-office) — /api/v1/collections/* (collections.controller.ts).
// Lecture : recouvrement.lire ; scan et relances : recouvrement.executer.
import { apiFetch } from './api';

export interface ApiArrear {
  arrearId: string;
  installmentId: string | null;
  contractId: string;
  dueDate: string;
  daysOverdue: number;
  status: string;
  nextAction: string | null;
  nextActionDue: string | null;
  collectionScore: number | null;
  contractNo?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  structureId?: string | null;
  structureName?: string | null;
  amountDue?: number;
}

export type CollectionActionType =
  'sms' | 'appel' | 'lettre' | 'visite' | 'mobilisation_caution' | 'mise_en_demeure';

export const ACTION_LABELS: Record<CollectionActionType, string> = {
  sms: 'SMS',
  appel: 'Appel',
  lettre: 'Lettre',
  visite: 'Visite',
  mobilisation_caution: 'Mobilisation de la caution',
  mise_en_demeure: 'Mise en demeure',
};

export interface ArrearFilters {
  minDays?: number;
  maxDays?: number;
  structureId?: string;
}

export interface ScanStats {
  created: number;
  updated: number;
  regularised: number;
  total: number;
}

export interface ApiCollectionAction {
  id: string;
  actionType: CollectionActionType;
  result: string | null;
  channelRef: string | null;
  executedAt: string;
  executedByName: string | null;
}

export async function fetchArrears(filters: ArrearFilters = {}): Promise<ApiArrear[]> {
  const q = new URLSearchParams();
  if (filters.minDays != null) q.set('minDays', String(filters.minDays));
  if (filters.maxDays != null) q.set('maxDays', String(filters.maxDays));
  if (filters.structureId) q.set('structureId', filters.structureId);
  const qs = q.toString();
  const res = await apiFetch<{ arrears: ApiArrear[] }>(
    `/api/v1/collections/arrears${qs ? `?${qs}` : ''}`
  );
  return res.arrears;
}

/** Lance un scan à la demande (recouvrement.executer) ; rend la file à jour et les compteurs. */
export async function scanArrearsApi(): Promise<{ arrears: ApiArrear[]; stats: ScanStats }> {
  return apiFetch('/api/v1/collections/scan', { method: 'POST', body: '{}' });
}

export async function fetchArrearActions(arrearId: string): Promise<ApiCollectionAction[]> {
  const res = await apiFetch<{ actions: ApiCollectionAction[] }>(
    `/api/v1/collections/arrears/${arrearId}/actions`
  );
  return res.actions;
}

export async function recordCollectionActionApi(input: {
  arrearId: string;
  actionType: CollectionActionType;
  result?: string;
  channelRef?: string;
}): Promise<{ id: string }> {
  const res = await apiFetch<{ action: { id: string } }>('/api/v1/collections/actions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.action;
}
