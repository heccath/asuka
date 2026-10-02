// Service rôles & permissions (P4) — éditeur RBAC.
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { count, eq } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { rolePermissions, roles, userRoles } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

export interface RoleView {
  id: string;
  code: string;
  name: string;
  isTemplate: boolean;
  parentId: string | null;
  permissions: { module: string; action: string }[];
  members: number;
}

/**
 * Rôles racine : leur matrice est la référence de TOUS les autres rôles
 * (les rôles métier en héritent via `roles.parent_id`). Réécrire ou
 * supprimer leurs permissions porte atteinte à la fois au RBAC et à la
 * sécurité.
 *
 * Verrou CH-1 : ces deux opérations sont interdites depuis l'API, quelle
 * que soit la permission détenue. `removeRole` refusait déjà les rôles
 * `is_template` (or les deux le sont), mais `setPermissions` ne regardait
 * que l'existence du rôle — un caissier pouvait vider la matrice du
 * `super_admin` et se verrouiller dehors tout l'opérateur avec.
 */
const PROTECTED_ROLE_CODES = new Set(['super_admin', 'system']);

function assertNotProtected(role: { code: string; isTemplate: boolean }, action: string): void {
  if (PROTECTED_ROLE_CODES.has(role.code)) {
    throw new HttpError(
      `Le rôle « ${role.code} » est un rôle racine : ${action} est interdite.`,
      403,
      'forbidden'
    );
  }
}

export async function listRoles(): Promise<RoleView[]> {
  const db = getDb();
  const rows = await db.select().from(roles);
  const result: RoleView[] = [];
  for (const r of rows) {
    const perms = await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, r.id));
    const mem = await db.select({ c: count() }).from(userRoles).where(eq(userRoles.roleId, r.id));
    result.push({
      id: r.id,
      code: r.code,
      name: r.name,
      isTemplate: r.isTemplate,
      parentId: r.parentId,
      permissions: perms,
      members: mem[0]?.c ?? 0,
    });
  }
  return result;
}

export async function createRole(input: {
  code: string;
  name: string;
}): Promise<{ id: string; code: string; name: string }> {
  const db = getDb();
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  const existing = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.code, code))
    .limit(1);
  if (existing[0]) throw new HttpError(`Code rôle déjà utilisé : ${code}`, 409, 'conflict');
  const created = await db
    .insert(roles)
    .values({ code, name, isTemplate: false })
    .returning({ id: roles.id });
  await auditWrite({
    action: 'roles.created',
    entityType: 'roles',
    entityId: created[0].id,
    after: { code, name },
  });
  return { id: created[0].id, code, name };
}

export async function renameRole(roleId: string, name: string): Promise<void> {
  const db = getDb();
  const current = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!current[0]) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  assertNotProtected(current[0], 'la renomination');
  await db.update(roles).set({ name }).where(eq(roles.id, roleId));
  await auditWrite({
    action: 'roles.renamed',
    entityType: 'roles',
    entityId: roleId,
    before: { name: current[0].name },
    after: { name },
  });
}

export async function setPermissions(
  roleId: string,
  permissions: { module: string; action: string }[]
): Promise<number> {
  const db = getDb();
  const role = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role[0]) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  assertNotProtected(role[0], 'la réécriture des permissions');
  await db.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
  if (permissions.length > 0) {
    await db
      .insert(rolePermissions)
      .values(permissions.map(p => ({ roleId, module: p.module, action: p.action })));
  }
  await auditWrite({
    action: 'roles.permissions_updated',
    entityType: 'roles',
    entityId: roleId,
    after: { count: permissions.length },
  });
  return permissions.length;
}

export async function removeRole(roleId: string): Promise<void> {
  const db = getDb();
  const role = await db.select().from(roles).where(eq(roles.id, roleId)).limit(1);
  if (!role[0]) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  assertNotProtected(role[0], 'la suppression');
  if (role[0].isTemplate)
    throw new HttpError('Les rôles template ne peuvent pas être supprimés.', 400, 'bad_request');
  const mem = await db.select({ c: count() }).from(userRoles).where(eq(userRoles.roleId, roleId));
  if ((mem[0]?.c ?? 0) > 0)
    throw new HttpError('Rôle encore rattaché à des utilisateurs.', 400, 'bad_request');
  await db.delete(roles).where(eq(roles.id, roleId));
  await auditWrite({
    action: 'roles.deleted',
    entityType: 'roles',
    entityId: roleId,
    before: { code: role[0].code, name: role[0].name },
  });
}
