// Client reporting (back-office) — branchement de /bo/reporting sur
// /api/v1/reporting/kpis (reporting.controller.ts, reporting.lire).
import { apiFetch } from './api';

export interface ApiKpis {
  [key: string]: unknown;
}

export async function fetchKpis(): Promise<ApiKpis> {
  const res = await apiFetch<{ kpis: ApiKpis }>('/api/v1/reporting/kpis');
  return res.kpis;
}
