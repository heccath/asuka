// Service Supervision & Support tracé (SP20 — US-P-25/26, SP20-T3).
//  - supervision()        : KPI par opérateur (compteurs uniquement — jamais les
//                           données métier des clients, US-P-25) ;
//  - tenantHealth(id)     : santé détaillée d'un tenant (activité, jobs d'import,
//                           file de synchro, sessions support) — monitoring ;
//  - openSupportSession / closeSupportSession / listSupportSessions : accès
//    d'assistance limité, temporaire, entièrement tracé (US-P-26).
// Toutes les fonctions SQL sont SECURITY DEFINER et re-vérifient l'autorisation
// (super admin OU support plateforme). La table support_sessions n'est pas
// accessible directement par l'application.
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';

import { firstRow, PlatformError, raiseSqlError } from './onboarding.js';

export interface SupervisionRow {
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

export interface TenantHealth {
  tenant_id: string;
  code: string;
  status: string;
  nb_utilisateurs_actifs: number;
  jobs_import_recents: unknown[];
  sync_en_attente: number;
  sessions_support_actives: number;
  evenements_audit_7j: number;
}

export interface SupportSession {
  id: string;
  tenant_id: string;
  tenant_code: string;
  opened_by: string;
  opened_by_email: string;
  reason: string;
  opened_at: string;
  expires_at: string;
  closed_at: string | null;
  status: string;
  status_effectif: string;
}

/** Supervision plateforme : KPI par opérateur (US-P-25). */
export async function supervision(userId: string): Promise<SupervisionRow[]> {
  let result: { rows: { value: SupervisionRow[] }[] };
  try {
    result = await getDb().execute<{ value: SupervisionRow[] }>(
      sql`SELECT app_platform_supervision(${userId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

/** Santé détaillée d'un tenant (SP20-T3 — monitoring). */
export async function tenantHealth(userId: string, tenantId: string): Promise<TenantHealth> {
  let result: { rows: { value: TenantHealth }[] };
  try {
    result = await getDb().execute<{ value: TenantHealth }>(
      sql`SELECT app_platform_tenant_health(${userId}::uuid, ${tenantId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

export interface OpenSupportSessionInput {
  tenantId: string;
  reason: string;
  durationMinutes?: number;
}

/** Ouvre une session d'assistance temporaire et tracée (US-P-26). */
export async function openSupportSession(
  userId: string,
  input: OpenSupportSessionInput
): Promise<SupportSession> {
  if (!input.tenantId || !/^[0-9a-f-]{36}$/i.test(input.tenantId)) {
    throw new PlatformError('tenantId invalide.', 400, 'bad_request');
  }
  if (!input.reason || input.reason.trim().length < 10 || input.reason.trim().length > 240) {
    throw new PlatformError('Motif requis (10 à 240 caractères).', 400, 'bad_request');
  }
  const duration = input.durationMinutes ?? 30;
  if (!Number.isInteger(duration) || duration < 5 || duration > 240) {
    throw new PlatformError('Durée de session invalide (5 à 240 min).', 400, 'bad_request');
  }
  let result: { rows: { value: SupportSession }[] };
  try {
    result = await getDb().execute<{ value: SupportSession }>(
      sql`SELECT app_platform_open_support_session(
        ${userId}::uuid, ${input.tenantId}::uuid, ${input.reason}, ${duration}
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

/** Clôture une session d'assistance active (US-P-26). */
export async function closeSupportSession(userId: string, sessionId: string): Promise<SupportSession> {
  let result: { rows: { value: SupportSession }[] };
  try {
    result = await getDb().execute<{ value: SupportSession }>(
      sql`SELECT app_platform_close_support_session(${userId}::uuid, ${sessionId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

/** Liste des sessions support — optionnellement filtrées par tenant. */
export async function listSupportSessions(
  userId: string,
  tenantId?: string
): Promise<SupportSession[]> {
  let result: { rows: { value: SupportSession[] }[] };
  try {
    result = await getDb().execute<{ value: SupportSession[] }>(
      sql`SELECT app_platform_list_support_sessions(${userId}::uuid, ${tenantId ?? null}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

export interface PlatformInvoiceRow {
  id: string;
  tenant_id: string;
  tenant_code: string;
  tenant_name: string;
  period: string;
  amount: number;
  amount_paid: number;
  status: string;
}

export interface PlatformBillingView {
  invoices: PlatformInvoiceRow[];
  totals: {
    ca_abonnements: number;
    factures_emises: number;
    factures_impayees: number;
    total_impaye: number;
  };
}

/** Facturation consolidée plateforme (US-P-19 → 21) — super admin/support. */
export async function listPlatformInvoices(userId: string, period?: string): Promise<PlatformBillingView> {
  let result: { rows: { value: PlatformBillingView }[] };
  try {
    result = await getDb().execute<{ value: PlatformBillingView }>(
      sql`SELECT app_platform_list_invoices(${userId}::uuid, ${period ?? null}::varchar) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}
