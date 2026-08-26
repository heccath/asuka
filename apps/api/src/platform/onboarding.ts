// Service plateforme — onboarding opérateur (SP16, US-P-01 → 06).
//
// Toutes les opérations passent par des fonctions SQL SECURITY DEFINER
// (migration 0014) : le super admin plateforme n'a pas de tenant
// (app_current_tenant() = NULL) et la RLS FORCE rendrait les tables tenantes
// invisibles. Les fonctions vérifient l'autorisation (app_platform_is_superadmin
// / app_platform_has_permission) et écrivent l'audit (app_audit).
import { sql } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { getDb } from '../db/context.js';

// getDb().execute() retourne un QueryResult pg complet ({ command, rowCount,
// rows, fields }) — on lit toujours la propriété `rows` (tableau de lignes).

/**
 * Erreur métier remontée des fonctions SQL SECURITY DEFINER. Drizzle enveloppe
 * l'erreur pg dans « Failed query: … » (le message d'origine est dans `cause`) ;
 * on le ré-extrait et on mappe le code SQL vers un statut HTTP exploitable.
 */
export class PlatformError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'PlatformError';
    this.status = status;
    this.code = code;
  }
}

/** Rejette avec une erreur métier propre à partir d'une erreur SQL drizzle. */
export function raiseSqlError(err: unknown): never {
  const cause = (err as { cause?: { code?: string; message?: string } }).cause;
  const sqlCode = cause?.code;
  const sqlMessage = cause?.message ?? (err as Error).message;
  switch (sqlCode) {
    case '23505': // unique_violation — code tenant déjà utilisé
      throw new PlatformError(sqlMessage, 409, 'tenant_code_exists');
    case '42501': // permission_denied — super admin requis
      throw new PlatformError(sqlMessage, 403, 'forbidden');
    case 'P0002': // no_data_found — tenant introuvable
    case '02000': // no_data_found (SQLSTATE) — session/tenant introuvable
      throw new PlatformError(sqlMessage, 404, 'not_found');
    case '22004':
    case '22023': // null/check — validation
    case '22P02': // invalid_text_representation (uuid invalide)
    case '22001': // string_too_long (motif > 240)
      throw new PlatformError(sqlMessage, 400, 'bad_request');
    default:
      throw new PlatformError(sqlMessage, 500, 'platform_error');
  }
}

export interface CreateTenantInput {
  code: string;
  name: string;
  country: string; // ISO 3166 (2 lettres)
  currency: string; // ISO 4217 (3 lettres)
  adminEmail: string;
  adminPassword: string; // mot de passe en clair — haché ici (bcrypt)
  adminFirstName?: string;
  adminLastName?: string;
  config?: Record<string, unknown>;
}

export interface TenantCreated {
  tenant_id: string;
  code: string;
  structure_id: string;
  admin_user_id: string;
  roles: number;
  products: number;
}

interface Row<T> {
  [key: string]: unknown; // nécessaire pour Record<string, unknown> de execute<T>
  value: T;
}

export function firstRow<T>(result: { rows: Row<T>[] }): T {
  if (!result.rows[0]) throw new Error('Réponse vide du moteur SQL.');
  return result.rows[0].value;
}

/**
 * Crée un tenant complet (US-P-01) : tenant 'essai' + structure siège + profils
 * clonés (US-P-05) + produit MCI/EPN/TON (US-P-06) + admin + 10 étapes wizard.
 */
export async function createTenant(
  createdBy: string,
  input: CreateTenantInput
): Promise<TenantCreated> {
  const passwordHash = await hashPassword(input.adminPassword);
  const config = input.config ?? {};
  let result: { rows: Row<TenantCreated>[] };
  try {
    result = await getDb().execute<Row<TenantCreated>>(
      sql`SELECT app_platform_create_tenant(
        ${createdBy}::uuid,
        ${input.code},
        ${input.name},
        ${input.country},
        ${input.currency},
        ${input.adminEmail},
        ${passwordHash},
        ${input.adminFirstName ?? ''}, ${input.adminLastName ?? ''},
        ${config}::jsonb
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

/** Liste des tenants (console plateforme) — super admin plateforme. */
export async function listTenants(userId: string): Promise<unknown[]> {
  let result: { rows: Row<unknown[]>[] };
  try {
    result = await getDb().execute<Row<unknown[]>>(
      sql`SELECT app_platform_list_tenants(${userId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

/** Détail d'un tenant (structures, wizard, produits) — super admin plateforme. */
export async function getTenant(userId: string, tenantId: string): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_get_tenant(${userId}::uuid, ${tenantId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

/** Change le statut d'un tenant (essai → actif/suspendu/sortie — US-P-09). */
export async function updateTenantStatus(
  userId: string,
  tenantId: string,
  status: 'essai' | 'actif' | 'suspendu' | 'sortie'
): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_update_tenant_status(
        ${userId}::uuid, ${tenantId}::uuid, ${status}
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

export type WizardStepStatus = 'a_faire' | 'en_cours' | 'fait';

/** Étapes du wizard d'un tenant (US-P-02) — admin plateforme ou opérateur. */
export async function wizardList(userId: string, tenantId: string): Promise<unknown[]> {
  let result: { rows: Row<unknown[]>[] };
  try {
    result = await getDb().execute<Row<unknown[]>>(
      sql`SELECT app_platform_wizard_list(${userId}::uuid, ${tenantId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

/** Enregistre la progression d'une étape du wizard (upsert — reprenable). */
export async function wizardUpsert(
  userId: string,
  tenantId: string,
  stepKey: string,
  status: WizardStepStatus,
  data?: Record<string, unknown>
): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_wizard_upsert(
        ${userId}::uuid, ${tenantId}::uuid, ${stepKey}, ${status}, ${data ?? {}}::jsonb
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

// ---------------------------------------------------------------------------
// Finalisation de la configuration (0032) : config, comptes et produits.
// ---------------------------------------------------------------------------

export interface UpdateTenantInput {
  name: string;
  country: string;
  currency: string;
  config?: Record<string, unknown>;
}

/** Met à jour la configuration d'un opérateur (identité, pays, devise — 0032). */
export async function updateTenant(
  userId: string,
  tenantId: string,
  input: UpdateTenantInput
): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_update_tenant(
        ${userId}::uuid, ${tenantId}::uuid, ${input.name}, ${input.country},
        ${input.currency}, ${input.config ?? {}}::jsonb
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

/** Liste les utilisateurs (comptes) d'un opérateur — console plateforme. */
export async function listTenantUsers(userId: string, tenantId: string): Promise<unknown[]> {
  let result: { rows: Row<unknown[]>[] };
  try {
    result = await getDb().execute<Row<unknown[]>>(
      sql`SELECT app_platform_list_tenant_users(${userId}::uuid, ${tenantId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

export interface CreateTenantUserInput {
  structureId: string;
  email: string;
  password: string; // en clair — haché ici (bcrypt), comme la création du tenant
  firstName: string;
  lastName: string;
  roleCodes: string[];
}

/** Crée un utilisateur (compte) dans l'opérateur — console plateforme. */
export async function createTenantUser(
  userId: string,
  tenantId: string,
  input: CreateTenantUserInput
): Promise<unknown> {
  const passwordHash = await hashPassword(input.password);
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_create_tenant_user(
        ${userId}::uuid, ${tenantId}::uuid, ${input.structureId}::uuid,
        ${input.email}, ${passwordHash}, ${JSON.stringify(input.roleCodes)}::jsonb,
        ${input.firstName}, ${input.lastName}
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

/** Liste le catalogue produits d'un opérateur — console plateforme. */
export async function listTenantProducts(userId: string, tenantId: string): Promise<unknown[]> {
  let result: { rows: Row<unknown[]>[] };
  try {
    result = await getDb().execute<Row<unknown[]>>(
      sql`SELECT app_platform_list_tenant_products(${userId}::uuid, ${tenantId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

export interface CreateTenantProductInput {
  code: string;
  name: string;
  type: string;
  currency: string;
  params?: Record<string, unknown>;
  fees?: Array<{ fee_type: string; mode: string; value: number; imputation: string }>;
}

/** Crée un produit dans le catalogue de l'opérateur — console plateforme. */
export async function createTenantProduct(
  userId: string,
  tenantId: string,
  input: CreateTenantProductInput
): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_create_tenant_product(
        ${userId}::uuid, ${tenantId}::uuid, ${input.code}, ${input.name},
        ${input.type}, ${input.currency},
        ${input.params ?? {}}::jsonb,
        ${JSON.stringify(input.fees ?? [])}::jsonb
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

export interface CreateTenantRoleInput {
  code: string;
  name: string;
  permissions?: Array<{ module: string; action: string }>;
}

/** Liste les rôles & profils de l'opérateur (provisionnés + personnalisés). */
export async function listTenantRoles(userId: string, tenantId: string): Promise<unknown[]> {
  let result: { rows: Row<unknown[]>[] };
  try {
    result = await getDb().execute<Row<unknown[]>>(
      sql`SELECT app_platform_list_tenant_roles(${userId}::uuid, ${tenantId}::uuid) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  const value = firstRow(result!);
  return Array.isArray(value) ? value : [];
}

/** Crée un rôle personnalisé dans l'opérateur — console plateforme. */
export async function createTenantRole(
  userId: string,
  tenantId: string,
  input: CreateTenantRoleInput
): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_create_tenant_role(
        ${userId}::uuid, ${tenantId}::uuid, ${input.code}, ${input.name},
        ${JSON.stringify(input.permissions ?? [])}::jsonb
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}

export interface CreateTenantStructureInput {
  name: string;
  type: 'siege' | 'agence' | 'point_de_service';
  zone?: string;
  parentId?: string | null;
}

/** Crée une agence / point de service dans l'opérateur — console plateforme.
 *  La structure siège est provisionnée à la création du tenant (0014). */
export async function createTenantStructure(
  userId: string,
  tenantId: string,
  input: CreateTenantStructureInput
): Promise<unknown> {
  let result: { rows: Row<unknown>[] };
  try {
    result = await getDb().execute<Row<unknown>>(
      sql`SELECT app_platform_create_tenant_structure(
        ${userId}::uuid, ${tenantId}::uuid, ${input.name},
        ${input.type}, ${input.zone ?? null}, ${input.parentId ?? null}::uuid
      ) AS value`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return firstRow(result!);
}
