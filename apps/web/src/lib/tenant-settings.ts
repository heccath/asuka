// Client paramètres du tenant (Phase E2 + 0046) — branchement de /bo/parametrage sur
// GET/PATCH /api/v1/tenant/settings (tenants.config) et GET/PUT /api/v1/tenant (tenants colonnes 0046).
// Gates serveur : parametrage.lire / parametrage.configurer.
import { apiFetch } from './api';

export type TenantSettings = Record<string, unknown>;

export interface TenantDetails {
  id: string;
  code: string;
  name: string;
  legalName: string | null;
  sigle: string | null;
  registrationNumber: string | null;
  taxId: string | null;
  licenseNumber: string | null;
  licenseDate: string | null;
  incorporationDate: string | null;
  country: string;
  baseCurrency: string;
  status: string;
  headquartersAddress: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  website: string | null;
  directorName: string | null;
  directorEmail: string | null;
  displayName: string | null;
  logoUrl: string | null;
  logoDarkUrl: string | null;
  faviconUrl: string | null;
  primaryColor: string | null;
  secondaryColor: string | null;
  config: Record<string, unknown>;
}

export async function fetchTenant(): Promise<TenantDetails> {
  const res = await apiFetch<{ tenant: TenantDetails }>('/api/v1/tenant');
  return res.tenant;
}

export async function updateTenant(patch: Partial<TenantDetails>): Promise<TenantDetails> {
  const res = await apiFetch<{ tenant: TenantDetails }>('/api/v1/tenant', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return res.tenant;
}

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
