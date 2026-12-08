// Client reporting (back-office) — /api/v1/reporting/* (reporting.controller.ts).
// Lecture : reporting.lire ; définitions : reporting.configurer ; exécution et
// export : reporting.exporter.
import { API_URL, ApiError, apiFetch } from './api';
import { getToken } from './session';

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

export interface ApiConsolidatedAlert {
  type: string;
  min: { structureId: string; name: string; encoursPerClient: number };
  max: { structureId: string; name: string; encoursPerClient: number };
}

export interface ApiConsolidated {
  byStructure: ApiConsolidatedLine[];
  totals: {
    encours: number;
    savings: number;
    cashFlowMonth: number;
    encoursPerClient: number;
  };
  alerts: ApiConsolidatedAlert[];
}

export async function fetchConsolidated(): Promise<ApiConsolidated> {
  const res = await apiFetch<{ report: ApiConsolidated }>('/api/v1/reporting/consolidated');
  return res.report;
}

// --- Rapports réglementaire (LCB-FT) et social ------------------------------

export interface ApiRegulatory {
  asOf: string;
  alerts: { ouvertes: number; en_analyse: number; cloturees: number; total: number };
  declarations: { total: number; lastMonth: number };
  frozenClients: number;
}

export interface ApiSocial {
  asOf: string;
  reach: {
    activeClients: number;
    kycValidated: number;
    kycCoverage: number;
    femaleShare: number;
    ruralShare: number;
  };
  onboarding: { guichet: number; byChannel: { channel: string; count: number }[] };
}

export async function fetchRegulatory(): Promise<ApiRegulatory> {
  const res = await apiFetch<{ report: ApiRegulatory }>('/api/v1/reporting/regulatory');
  return res.report;
}

export async function fetchSocial(): Promise<ApiSocial> {
  const res = await apiFetch<{ report: ApiSocial }>('/api/v1/reporting/social');
  return res.report;
}

// --- Rapports programmés ----------------------------------------------------

export type ReportType = 'kpi' | 'consolide' | 'reglementaire' | 'social';
export type ReportPeriodicity = 'quotidien' | 'hebdomadaire' | 'mensuel' | 'a_la_demande';

export interface ApiReportDefinition {
  id: string;
  name: string;
  type: ReportType;
  periodicity: ReportPeriodicity;
  recipients: string[];
  format: string;
  enabled: boolean;
  nextRunAt: string | null;
  createdAt: string;
}

export interface ApiReportRun {
  id: string;
  definitionId: string;
  runAt: string;
  fileRef: string | null;
}

export async function fetchReportDefinitions(): Promise<ApiReportDefinition[]> {
  const res = await apiFetch<{ definitions: ApiReportDefinition[] }>(
    '/api/v1/reporting/definitions'
  );
  return res.definitions;
}

export async function createReportDefinitionApi(input: {
  name: string;
  type: ReportType;
  periodicity: ReportPeriodicity;
  recipients?: string[];
}): Promise<{ id: string }> {
  const res = await apiFetch<{ definition: { id: string } }>('/api/v1/reporting/definitions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.definition;
}

export async function deleteReportDefinitionApi(id: string): Promise<void> {
  await apiFetch(`/api/v1/reporting/definitions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function runReportApi(id: string): Promise<{ runId: string; type: string }> {
  const res = await apiFetch<{ run: { runId: string; type: string } }>(
    `/api/v1/reporting/definitions/${encodeURIComponent(id)}/run`,
    { method: 'POST' }
  );
  return res.run;
}

export async function fetchReportRuns(definitionId?: string): Promise<ApiReportRun[]> {
  const qs = definitionId ? `?definitionId=${encodeURIComponent(definitionId)}` : '';
  const res = await apiFetch<{ runs: ApiReportRun[] }>(`/api/v1/reporting/runs${qs}`);
  return res.runs;
}

// --- Téléchargement CSV -----------------------------------------------------

/** Télécharge un fichier protégé (jeton Bearer) et le propose à l'enregistrement. */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let message = `Téléchargement impossible (${res.status}).`;
    try {
      const body = (await res.json()) as { message?: unknown };
      if (typeof body.message === 'string' && body.message) message = body.message;
    } catch {
      // corps non JSON : message par défaut
    }
    throw new ApiError(res.status, 'download_failed', message, path);
  }
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Exécute la définition et télécharge le CSV du jour. */
export function exportDefinitionCsv(definitionId: string): Promise<void> {
  return downloadFile(
    `/api/v1/reporting/export?definitionId=${encodeURIComponent(definitionId)}`,
    'rapport.csv'
  );
}

/** Re-télécharge une exécution archivée. */
export function downloadRunCsv(runId: string): Promise<void> {
  return downloadFile(
    `/api/v1/reporting/runs/${encodeURIComponent(runId)}/download`,
    'rapport.csv'
  );
}

export interface ApiSeriesPoint {
  month: string;
  decaisse: number;
  rembourse: number;
  epargneNette: number;
}

export interface ApiSeries {
  months: ApiSeriesPoint[];
  hasHistory: boolean;
}

/** Séries mensuelles sur 12 mois (reporting.lire). */
export async function fetchSeries(): Promise<ApiSeries> {
  const res = await apiFetch<{ series: ApiSeries }>('/api/v1/reporting/series');
  return res.series;
}
