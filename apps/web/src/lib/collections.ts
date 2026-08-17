// Client recouvrement (back-office) — branchement de /bo/recouvrement sur
// /api/v1/collections/arrears (collections.controller.ts, recouvrement.lire).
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
}

export async function fetchArrears(): Promise<ApiArrear[]> {
  const res = await apiFetch<{ arrears: ApiArrear[] }>('/api/v1/collections/arrears');
  return res.arrears;
}
