// Client opérateurs (console plateforme) — branchement de /pf/operateurs sur
// /api/v1/platform/tenants (liste, détail, statut). Gate serveur : jeton
// plateforme. Mode démo : état local côté page.
import { apiFetch } from './api';

export interface ApiTenant {
  id: string;
  code: string;
  name: string;
  country: string;
  base_currency: string;
  status: string;
  users: number;
  products: number;
  structures: number;
  wizard_done: number;
  wizard_total: number;
  created_at: string;
  legal_name?: string | null;
  sigle?: string | null;
  city?: string | null;
  region?: string | null;
  headquarters_address?: string | null;
  contact_phone?: string | null;
  contact_email?: string | null;
  website?: string | null;
  director_name?: string | null;
  logo_url?: string | null;
  primary_color?: string | null;
}

export interface ApiTenantDetail {
  id?: string;
  code?: string;
  name?: string;
  status?: string;
  structures?: unknown[];
  wizard?: unknown[];
  products?: unknown[];
  [key: string]: unknown;
}

export async function fetchTenants(): Promise<ApiTenant[]> {
  const res = await apiFetch<{ tenants: ApiTenant[] }>('/api/v1/platform/tenants');
  return res.tenants;
}

export async function fetchTenantDetail(id: string): Promise<ApiTenantDetail> {
  const res = await apiFetch<{ tenant: ApiTenantDetail }>(`/api/v1/platform/tenants/${id}`);
  return res.tenant;
}

export async function updateTenantStatusApi(
  id: string,
  status: 'essai' | 'actif' | 'suspendu' | 'sortie'
): Promise<unknown> {
  return apiFetch(`/api/v1/platform/tenants/${id}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });
}

/** Création d'un opérateur (US-P-01) — super admin plateforme.
 *  Réponse réelle : tenant_id (pas id), code, structure_id, admin_user_id,
 *  rôles et produits provisionnés. */
export interface ApiTenantCreated {
  tenant_id: string;
  code: string;
  structure_id: string;
  admin_user_id: string;
  roles: number;
  products: number;
}

export async function createOperatorApi(input: {
  code: string;
  name: string;
  country: string;
  currency: string;
  adminEmail: string;
  adminPassword: string;
  adminFirstName: string;
  adminLastName: string;
}): Promise<ApiTenantCreated> {
  const res = await apiFetch<{ tenant: ApiTenantCreated }>('/api/v1/platform/tenants', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.tenant;
}

export interface ApiSupervisionRow {
  id: string;
  code: string;
  name: string;
  country: string;
  base_currency: string;
  status: string;
  created_at: string;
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

/** Supervision plateforme (US-P-25) : KPIs par opérateur. */
export async function fetchSupervision(): Promise<ApiSupervisionRow[]> {
  const res = await apiFetch<{ tenants: ApiSupervisionRow[] }>('/api/v1/platform/supervision');
  return res.tenants;
}

export interface ApiPlatformInvoice {
  id: string;
  tenant_id: string;
  tenant_code: string;
  tenant_name: string;
  period: string;
  amount: number;
  amount_paid: number;
  status: string;
}

export interface ApiPlatformBilling {
  invoices: ApiPlatformInvoice[];
  totals: {
    ca_abonnements: number;
    factures_emises: number;
    factures_impayees: number;
    total_impaye: number;
  };
}

/** Facturation consolidée plateforme (US-P-19 → 21). */
export async function fetchPlatformBilling(period?: string): Promise<ApiPlatformBilling> {
  const qs = period ? `?period=${encodeURIComponent(period)}` : '';
  return apiFetch<ApiPlatformBilling>(`/api/v1/platform/billing/invoices${qs}`);
}

export interface ApiWizardStep {
  step_key: string;
  label?: string;
  status: string;
  order?: number;
}

export async function fetchWizardApi(tenantId: string): Promise<ApiWizardStep[]> {
  const res = await apiFetch<{ steps: ApiWizardStep[] }>(
    `/api/v1/platform/tenants/${tenantId}/wizard`
  );
  return res.steps;
}

export async function updateWizardApi(
  tenantId: string,
  stepKey: string,
  status: 'a_faire' | 'en_cours' | 'fait',
  data?: Record<string, unknown>
): Promise<unknown> {
  return apiFetch(`/api/v1/platform/tenants/${tenantId}/wizard/${stepKey}`, {
    method: 'PUT',
    body: JSON.stringify({ status, data: data ?? {} }),
  });
}

// ---------------------------------------------------------------------------
// Finalisation de la configuration d'un opérateur (0032) : config, comptes,
// produits — endpoints /api/v1/platform/tenants/:id/* (super admin plateforme).
// ---------------------------------------------------------------------------

export interface ApiTenantUser {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  level: string;
  status: string;
  last_login_at: string | null;
  created_at: string;
  structure_name: string | null;
  structure_type: string | null;
  roles: string[];
}

function normalizeTenantUser(raw: Record<string, unknown>): ApiTenantUser {
  const r = raw as Record<string, unknown> & {
    first_name?: string;
    last_name?: string;
    lastName?: string;
    firstName?: string;
  };
  return {
    id: String(r.id),
    email: String(r.email ?? ''),
    firstName: r.firstName ?? r.first_name ?? null,
    lastName: r.lastName ?? r.last_name ?? null,
    level: String(r.level ?? ''),
    status: String(r.status ?? ''),
    last_login_at: (r.last_login_at ?? (r as Record<string, unknown>).lastLoginAt ?? null) as
      string | null,
    created_at: String(r.created_at ?? (r as Record<string, unknown>).createdAt ?? ''),
    structure_name: (r.structure_name ?? (r as Record<string, unknown>).structureName ?? null) as
      string | null,
    structure_type: (r.structure_type ?? (r as Record<string, unknown>).structureType ?? null) as
      string | null,
    roles: (r.roles as string[]) ?? [],
  };
}

export async function fetchTenantUsers(tenantId: string): Promise<ApiTenantUser[]> {
  const res = await apiFetch<{ users: Record<string, unknown>[] }>(
    `/api/v1/platform/tenants/${tenantId}/users`
  );
  return res.users.map(normalizeTenantUser);
}

export async function createTenantUserApi(
  tenantId: string,
  input: {
    structureId: string;
    email: string;
    password: string;
    firstName: string;
    lastName: string;
    roleCodes: string[];
  }
): Promise<ApiTenantUser> {
  const res = await apiFetch<{ user: Record<string, unknown> }>(
    `/api/v1/platform/tenants/${tenantId}/users`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return normalizeTenantUser(res.user);
}

export interface ApiTenantProduct {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  currencies: string[];
  params: Record<string, unknown>;
  fees: Array<{ fee_type: string; mode: string; value: string; imputation: string }>;
}

export async function fetchTenantProducts(tenantId: string): Promise<ApiTenantProduct[]> {
  const res = await apiFetch<{ products: ApiTenantProduct[] }>(
    `/api/v1/platform/tenants/${tenantId}/products`
  );
  return res.products;
}

export async function createTenantProductApi(
  tenantId: string,
  input: {
    code: string;
    name: string;
    type: string;
    currency: string;
    params?: Record<string, unknown>;
    fees?: Array<{ fee_type: string; mode: string; value: number; imputation: string }>;
  }
): Promise<ApiTenantProduct> {
  const res = await apiFetch<{ product: ApiTenantProduct }>(
    `/api/v1/platform/tenants/${tenantId}/products`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.product;
}

export async function updateTenantConfigApi(
  tenantId: string,
  input: { name: string; country: string; currency: string }
): Promise<unknown> {
  return apiFetch(`/api/v1/platform/tenants/${tenantId}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// Rôles & profils de l'opérateur (0034) : liste + création de profils custom.
// ---------------------------------------------------------------------------

export interface ApiTenantRole {
  id: string;
  code: string;
  name: string;
  is_template: boolean;
  permissions: Array<{ module: string; action: string }>;
  members: number;
}

export async function fetchTenantRoles(tenantId: string): Promise<ApiTenantRole[]> {
  const res = await apiFetch<{ roles: ApiTenantRole[] }>(
    `/api/v1/platform/tenants/${tenantId}/roles`
  );
  return res.roles;
}

export async function createTenantRoleApi(
  tenantId: string,
  input: { code: string; name: string; permissions: Array<{ module: string; action: string }> }
): Promise<ApiTenantRole> {
  const res = await apiFetch<{ role: ApiTenantRole }>(
    `/api/v1/platform/tenants/${tenantId}/roles`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.role;
}

/** Modules du référentiel RBAC (miroir 0014) pour composer un profil custom. */
export const RBAC_MODULES = [
  'tableau_de_bord',
  'prospects',
  'clients',
  'demandes',
  'credits',
  'groupes',
  'tontines',
  'epargne',
  'caisse',
  'comptabilite',
  'reporting',
  'recouvrement',
  'parametrage',
  'utilisateurs',
  'notifications',
] as const;

export const RBAC_MODULE_LABEL: Record<string, string> = {
  tableau_de_bord: 'Tableau de bord',
  prospects: 'Prospects',
  clients: 'Clients',
  demandes: 'Demandes de crédit',
  credits: 'Crédits',
  groupes: 'Groupes',
  tontines: 'Tontines',
  epargne: 'Épargne',
  caisse: 'Caisse',
  comptabilite: 'Comptabilité',
  reporting: 'Reporting',
  recouvrement: 'Recouvrement',
  parametrage: 'Paramétrage',
  utilisateurs: 'Utilisateurs',
  notifications: 'Notifications',
};

/** Actions du référentiel RBAC (miroir 0014). */
export const RBAC_ACTIONS = [
  'lire',
  'creer',
  'modifier',
  'supprimer',
  'approuver',
  'executer',
  'exporter',
  'configurer',
  'evaluer',
  'decider',
  'octroyer',
  'ouvrir',
  'encaisser',
  'transferer',
  'cloturer',
  'envoyer',
] as const;

export const RBAC_ACTION_LABEL: Record<string, string> = {
  lire: 'Lire',
  creer: 'Créer',
  modifier: 'Modifier',
  supprimer: 'Supprimer',
  approuver: 'Approuver',
  executer: 'Exécuter',
  exporter: 'Exporter',
  configurer: 'Configurer',
  evaluer: 'Évaluer',
  decider: 'Décider',
  octroyer: 'Octroyer',
  ouvrir: 'Ouvrir',
  encaisser: 'Encaisser',
  transferer: 'Transférer',
  cloturer: 'Clôturer',
  envoyer: 'Envoyer',
};

// ---------------------------------------------------------------------------
// Structures de l'opérateur (0033) : création d'agences / points de service.
// ---------------------------------------------------------------------------

export interface ApiTenantStructure {
  id: string;
  parent_id: string | null;
  type: string;
  name: string;
  zone: string | null;
}

export async function createTenantStructureApi(
  tenantId: string,
  input: { name: string; type: string; zone?: string; parentId?: string | null }
): Promise<ApiTenantStructure> {
  const res = await apiFetch<{ structure: ApiTenantStructure }>(
    `/api/v1/platform/tenants/${tenantId}/structures`,
    { method: 'POST', body: JSON.stringify(input) }
  );
  return res.structure;
}
