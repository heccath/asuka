// Client supervision plateforme (Phase E4) — branchement de /pf/supervision sur
// /api/v1/platform/supervision + support-sessions (fonctions SECURITY DEFINER,
// gate jeton plateforme). Mode démo : état local côté page.
import { apiFetch } from './api';

export interface SupervisionRow {
  id: string;
  code: string;
  name: string;
  status: string;
  wizard_done: number;
  wizard_total: number;
  users: number;
  products: number;
  structures: number;
  contracts_actifs: number;
  clients: number;
  impaye_facturation: number;
  derniere_activite: string | null;
}

export interface SupportSessionRow {
  id: string;
  tenant_id: string;
  tenant_code: string;
  opened_by_email: string;
  reason: string;
  opened_at: string;
  expires_at: string;
  status: string;
  status_effectif: string;
}

export async function fetchSupervision(): Promise<SupervisionRow[]> {
  const res = await apiFetch<{ supervision: SupervisionRow[] }>('/api/v1/platform/supervision');
  return res.supervision;
}

export async function fetchSupportSessions(): Promise<SupportSessionRow[]> {
  const res = await apiFetch<{ sessions: SupportSessionRow[] }>('/api/v1/platform/support-sessions');
  return res.sessions;
}

export async function openSupportSessionApi(input: {
  tenantId: string;
  reason: string;
  durationMinutes?: number;
}): Promise<SupportSessionRow> {
  const res = await apiFetch<{ session: SupportSessionRow }>('/api/v1/platform/support-sessions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.session;
}

export async function closeSupportSessionApi(sessionId: string): Promise<SupportSessionRow> {
  const res = await apiFetch<{ session: SupportSessionRow }>(
    `/api/v1/platform/support-sessions/${sessionId}/close`,
    { method: 'POST' }
  );
  return res.session;
}
