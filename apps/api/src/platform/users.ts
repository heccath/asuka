// Service plateforme — gestion des utilisateurs par le super admin (Phase E3,
// migration 0019). Fonctions SQL SECURITY DEFINER + audit motivé. La
// « suppression » est une désactivation définitive (status 'desactive' +
// révocation des sessions) — l'audit immuable interdit le DELETE physique.
import { sql } from 'drizzle-orm';

import { hashPassword } from '../auth/password.js';
import { getDb } from '../db/context.js';

import { PlatformError, raiseSqlError } from './onboarding.js';

export interface PlatformUserRow {
  id: string;
  email: string;
  phone: string | null;
  level: string;
  status: string;
  tenantId: string | null;
  tenantCode: string | null;
  roleCodes: string[];
}

export interface CreatePlatformUserInput {
  email: string;
  password: string;
  roleCode: string;
}

/** Tous les utilisateurs de la plateforme (tous tenants + comptes plateforme). */
export async function listPlatformUsers(operatorId: string): Promise<PlatformUserRow[]> {
  const db = getDb();
  let res: Awaited<ReturnType<typeof db.execute>>;
  try {
    res = await db.execute<Record<string, unknown>>(
      sql`SELECT id, email, phone, level, status, tenant_id AS "tenantId",
                 tenant_code AS "tenantCode", role_codes AS "roleCodes"
          FROM app_platform_list_users(${operatorId}::uuid)`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return res.rows.map(r => ({
    id: String(r.id),
    email: String(r.email),
    phone: r.phone == null ? null : String(r.phone),
    level: String(r.level),
    status: String(r.status),
    tenantId: r.tenantId == null ? null : String(r.tenantId),
    tenantCode: r.tenantCode == null ? null : String(r.tenantCode),
    roleCodes: Array.isArray(r.roleCodes) ? (r.roleCodes as string[]) : [],
  }));
}

/** Crée un compte plateforme (super_admin | support) — retourne l'id. */
export async function createPlatformUser(
  operatorId: string,
  input: CreatePlatformUserInput
): Promise<string> {
  const db = getDb();
  try {
    const res = await db.execute<{ id: string }>(
      sql`SELECT app_platform_create_user(${operatorId}::uuid, ${input.email}, ${await hashPassword(input.password)}, ${input.roleCode}) AS id`
    );
    return res.rows[0]?.id;
  } catch (err) {
    raiseSqlError(err);
  }
  throw new PlatformError('Création impossible.', 500, 'platform_error');
}

/** Désactive définitivement un utilisateur (motif obligatoire, RG-2/RG-3). */
export async function disablePlatformUser(
  operatorId: string,
  userId: string,
  motif: string
): Promise<void> {
  const db = getDb();
  try {
    await db.execute(
      sql`SELECT app_platform_disable_user(${operatorId}::uuid, ${userId}::uuid, ${motif})`
    );
  } catch (err) {
    raiseSqlError(err);
  }
}
