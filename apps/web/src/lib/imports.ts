// Client imports (back-office) — /api/v1/imports/* (imports.controller.ts).
// Écriture et aperçu : clients.creer ; historique : clients.lire.
import { apiFetch } from './api';

export interface ApiImportPreview {
  columns: string[];
  missingColumns: string[];
  totalRows: number;
  validRows: number;
  errorRows: number;
  errors: { row: number; column?: string; message: string }[];
  errorsTruncated: boolean;
  sample: Record<string, string>[];
}

export interface ApiImportResult {
  jobId: string;
  status: 'termine' | 'partiel' | 'echec' | (string & Record<never, never>);
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedRows: number;
}

export interface ApiImportJob {
  id: string;
  filename: string;
  status: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  importedRows: number;
  report: { summary?: string } | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ApiImportError {
  id: string;
  rowNumber: number;
  columnName: string | null;
  message: string;
  rawRow: Record<string, string>;
}

/** Colonnes attendues du fichier CSV de clients (première ligne = en-têtes). */
export const CLIENT_CSV_COLUMNS = [
  { name: 'first_name', required: true, hint: 'Prénom' },
  { name: 'last_name', required: true, hint: 'Nom' },
  { name: 'phone', required: true, hint: 'Téléphone (format international conseillé)' },
  { name: 'email', required: false, hint: 'Adresse e-mail' },
  { name: 'type', required: false, hint: 'personne_physique (défaut) ou personne_morale' },
  { name: 'legal_name', required: false, hint: 'Raison sociale (personne morale)' },
] as const;

export const CLIENT_CSV_TEMPLATE =
  'first_name;last_name;phone;email\nAwa;Diop;+221771234567;awa@exemple.sn\n';

export async function previewClientsImportApi(content: string): Promise<ApiImportPreview> {
  const res = await apiFetch<{ preview: ApiImportPreview }>('/api/v1/imports/clients/preview', {
    method: 'POST',
    body: JSON.stringify({ content }),
  });
  return res.preview;
}

export async function importClientsApi(input: {
  filename: string;
  content: string;
  structureId: string;
}): Promise<ApiImportResult> {
  const res = await apiFetch<{ import: ApiImportResult }>('/api/v1/imports/clients', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.import;
}

export async function fetchImports(): Promise<ApiImportJob[]> {
  const res = await apiFetch<{ imports: ApiImportJob[] }>('/api/v1/imports');
  return res.imports;
}

export async function fetchImportDetail(
  id: string
): Promise<{ job: ApiImportJob; errors: ApiImportError[] }> {
  return apiFetch(`/api/v1/imports/${encodeURIComponent(id)}`);
}
