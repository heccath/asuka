// Service rôles & permissions (P4) — éditeur RBAC.
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { count, eq, sql } from 'drizzle-orm';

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

export async function listRoles(): Promise<RoleView[]> {
  const db = getDb();
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`))
    .rows[0]?.id;
  const rows = await db
    .select()
    .from(roles)
    .where(tenantId ? eq(roles.tenantId, tenantId) : undefined);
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
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`))
    .rows[0]?.id;
  if (!tenantId)
    throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');
  const existing = await db
    .select({ id: roles.id })
    .from(roles)
    .where(eq(roles.code, code))
    .limit(1);
  if (existing[0]) throw new HttpError(`Code rôle déjà utilisé : ${code}`, 409, 'conflict');
  const created = await db
    .insert(roles)
    .values({ tenantId, code, name, isTemplate: false })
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
