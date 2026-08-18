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

export interface ApiConsolidatedLine {
  structureId: string;
  name: string;
  type: string;
  zone: string | null;
  encours: number;
  savings: number;
  cashFlowMonth: number;
}

export interface ApiConsolidated {
  lines: ApiConsolidatedLine[];
  totals: { encours: number; savings: number; cashFlowMonth: number };
}

export async function fetchConsolidated(): Promise<ApiConsolidated> {
  const res = await apiFetch<{ report: ApiConsolidated }>('/api/v1/reporting/consolidated');
  return res.report;
}
