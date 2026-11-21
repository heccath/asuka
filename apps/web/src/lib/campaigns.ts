// Client campagnes de relance (D10a) — /api/v1/campaigns/* (campaigns.controller.ts).
// Lecture : notifications.lire ; création / planification : notifications.creer ;
// exécution immédiate : notifications.executer.
import { apiFetch } from './api';

export type CampaignChannel = 'sms' | 'email' | 'in_app' | 'whatsapp';
export type CampaignRecurrence = 'unique' | 'quotidien' | 'hebdomadaire' | 'mensuel';
export type CampaignSegment = 'clients_actifs' | 'clients_en_retard' | 'liste';
/** en_preparation = brouillon · active = planifiée. */
export type CampaignStatus = 'en_preparation' | 'active' | 'terminee' | 'annulee';

export interface CampaignAudience {
  segment: CampaignSegment;
  minDaysOverdue?: number;
  clientIds?: string[];
}

export interface ApiCampaign {
  id: string;
  name: string;
  status: CampaignStatus;
  channel: CampaignChannel | null;
  templateCode: string | null;
  messageBody: string | null;
  audience: CampaignAudience;
  scheduledAt: string | null;
  recurrence: CampaignRecurrence;
  nextRunAt: string | null;
  lastRunAt: string | null;
  endsAt: string | null;
  createdAt: string;
  stats: { envoye: number; echec: number; ignore: number };
}

export interface ApiDispatch {
  id: string;
  runId: string;
  clientId: string;
  clientName: string;
  channel: string;
  contact: string | null;
  status: 'envoye' | 'echec' | 'ignore';
  error: string | null;
  createdAt: string;
}

export interface ApiTemplate {
  code: string;
  channel: string;
  subject: string | null;
  body: string;
}

export interface ApiAudiencePreview {
  total: number;
  reachable: number;
  unreachable: number;
  frozen: number;
  sample: { id: string; name: string; contact: string | null }[];
}

export interface CampaignPayload {
  name: string;
  channel: CampaignChannel;
  templateCode?: string | null;
  messageBody?: string | null;
  audience: CampaignAudience;
  scheduledAt?: string | null;
  recurrence: CampaignRecurrence;
  endsAt?: string | null;
}

export async function fetchCampaigns(): Promise<ApiCampaign[]> {
  const res = await apiFetch<{ campaigns: ApiCampaign[] }>('/api/v1/campaigns');
  return res.campaigns;
}

export async function fetchCampaign(
  id: string
): Promise<{ campaign: ApiCampaign; dispatches: ApiDispatch[] }> {
  return apiFetch(`/api/v1/campaigns/${encodeURIComponent(id)}`);
}

export async function fetchCampaignTemplates(): Promise<ApiTemplate[]> {
  const res = await apiFetch<{ templates: ApiTemplate[] }>('/api/v1/campaigns/templates');
  return res.templates;
}

export async function previewAudienceApi(
  audience: CampaignAudience,
  channel: CampaignChannel
): Promise<ApiAudiencePreview> {
  const res = await apiFetch<{ preview: ApiAudiencePreview }>('/api/v1/campaigns/preview', {
    method: 'POST',
    body: JSON.stringify({ audience, channel }),
  });
  return res.preview;
}

export async function createCampaignApi(input: CampaignPayload): Promise<ApiCampaign> {
  const res = await apiFetch<{ campaign: ApiCampaign }>('/api/v1/campaigns', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.campaign;
}

export async function updateCampaignApi(id: string, input: CampaignPayload): Promise<ApiCampaign> {
  const res = await apiFetch<{ campaign: ApiCampaign }>(
    `/api/v1/campaigns/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(input) }
  );
  return res.campaign;
}

async function post(id: string, verb: 'schedule' | 'cancel'): Promise<ApiCampaign> {
  const res = await apiFetch<{ campaign: ApiCampaign }>(
    `/api/v1/campaigns/${encodeURIComponent(id)}/${verb}`,
    { method: 'POST' }
  );
  return res.campaign;
}

export const scheduleCampaignApi = (id: string): Promise<ApiCampaign> => post(id, 'schedule');
export const cancelCampaignApi = (id: string): Promise<ApiCampaign> => post(id, 'cancel');

export async function runCampaignApi(
  id: string
): Promise<{ runId: string; total: number; envoye: number; echec: number; ignore: number }> {
  const res = await apiFetch<{
    run: { runId: string; total: number; envoye: number; echec: number; ignore: number };
  }>(`/api/v1/campaigns/${encodeURIComponent(id)}/run`, { method: 'POST' });
  return res.run;
}

export async function deleteCampaignApi(id: string): Promise<void> {
  await apiFetch(`/api/v1/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
