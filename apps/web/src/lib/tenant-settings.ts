// Client paramètres du tenant (Phase E2) — branchement de /bo/parametrage sur
// GET/PATCH /api/v1/tenant/settings (tenants.config JSONB, scopé RLS tenant).
// Gates serveur : parametrage.lire / parametrage.configurer.
import { apiFetch } from './api';

export type TenantSettings = Record<string, unknown>;

export async function fetchTenantSettings(): Promise<TenantSettings> {
  const res = await apiFetch<{ settings: TenantSettings }>('/api/v1/tenant/settings');
  return res.settings ?? {};
}

export async function updateTenantSettings(settings: TenantSettings): Promise<TenantSettings> {
  const res = await apiFetch<{ settings: TenantSettings }>('/api/v1/tenant/settings', {
    method: 'PATCH',
    body: JSON.stringify({ settings }),
  });
  return res.settings ?? {};
}
