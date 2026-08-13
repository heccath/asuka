// Permissions effectives (RBAC) — extrait de routes/me.ts (SP21, ADR-006).
// `app_user_permissions` (migration 0007) : rôles directs + héritage.
import { sql } from 'drizzle-orm';

import { getDb } from '../../db/context.js';
import { HttpError } from '../../http-errors.js';

export interface PermissionRow {
  module: string;
  action: string;
}

/** Permissions effectives de l'utilisateur (rôles directs + héritage). */
export async function getPermissions(userId: string): Promise<PermissionRow[]> {
  const db = getDb();
  const rows = await db.execute<Record<string, unknown>>(
    sql`SELECT module, action FROM app_user_permissions(${userId}::uuid)`
  );
  return rows.rows.map(r => ({ module: String(r.module), action: String(r.action) }));
}

/** Vérifie une permission (module.action) pour l'utilisateur authentifié. */
export async function requirePermission(
  userId: string,
  module: string,
  action: string
): Promise<boolean> {
  const permissions = await getPermissions(userId);
  return permissions.some(p => p.module === module && p.action === action);
}

/**
 * Gate 403 : lève une HttpError au contrat exact de l'ancien router Express
 * ({ error: 'forbidden', message: 'Permission <module>.<action> requise.' }).
 */
export async function gatePermission(
  userId: string,
  module: string,
  action: string
): Promise<void> {
  if (!(await requirePermission(userId, module, action))) {
    throw new HttpError(`Permission ${module}.${action} requise.`, 403, 'forbidden');
  }
}
