// Client portail opérateur (back-office) — branchement de /bo/portail sur
// /api/v1/portal (portal.controller.ts, vue opérateur US-P-18).
import { apiFetch } from './api';

export interface ApiPortalView {
  tenant: {
    code: string;
    name: string;
    country: string;
    base_currency: string;
    status: string;
    config?: Record<string, unknown>;
  };
  kpis: {
    users?: number;
    structures?: number;
    products?: number;
    clients?: number;
    contracts_actifs?: number;
    [key: string]: unknown;
  };
  features: Array<{ key: string; enabled: boolean; label?: string }>;
}

export async function fetchPortalView(): Promise<ApiPortalView> {
  return apiFetch<ApiPortalView>('/api/v1/portal');
}

export async function fetchPortalFlags(): Promise<Array<{ key: string; enabled: boolean }>> {
  const res = await apiFetch<{ flags: Array<{ key: string; enabled: boolean }> }>('/api/v1/portal/flags');
  return res.flags;
}

export async function setFeatureFlagApi(key: string, enabled: boolean): Promise<void> {
  await apiFetch(`/api/v1/portal/flags/${key}`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  });
}
