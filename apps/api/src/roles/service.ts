// Service rôles & permissions (P4) — éditeur RBAC.
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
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
  const prisma = getPrisma();
  const db = getDb();
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0]?.id;
  const rows = await prisma.role.findMany({ where: tenantId ? { tenantId } : {}, orderBy: { code: 'asc' } });
  const result: RoleView[] = [];
  for (const r of rows) {
    const [perms, members] = await Promise.all([
      prisma.rolePermission.findMany({ where: { roleId: r.id }, select: { module: true, action: true } }),
      prisma.userRole.count({ where: { roleId: r.id } }),
    ]);
    result.push({ id: r.id, code: r.code, name: r.name, isTemplate: r.isTemplate, parentId: r.parentId, permissions: perms, members });
  }
  return result;
}

export async function createRole(input: { code: string; name: string }): Promise<{ id: string; code: string; name: string }> {
  const prisma = getPrisma();
  const db = getDb();
  const code = input.code.trim().toLowerCase();
  const name = input.name.trim();
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');
  let created;
  try {
    created = await prisma.role.create({ data: { tenantId, code, name, isTemplate: false }, select: { id: true } });
  } catch (err: unknown) {
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'P2002') {
      throw new HttpError(`Code rôle déjà utilisé : ${code}`, 409, 'conflict');
    }
    throw err;
  }
  await auditWrite({ action: 'roles.created', entityType: 'roles', entityId: created.id, after: { code, name } });
  return { id: created.id, code, name };
}

export async function renameRole(roleId: string, name: string): Promise<void> {
  const prisma = getPrisma();
  const current = await prisma.role.findFirst({ where: { id: roleId } });
  if (!current) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  await prisma.role.update({ where: { id: roleId }, data: { name } });
  await auditWrite({ action: 'roles.renamed', entityType: 'roles', entityId: roleId, before: { name: current.name }, after: { name } });
}

export async function setPermissions(roleId: string, permissions: { module: string; action: string }[]): Promise<number> {
  const prisma = getPrisma();
  const role = await prisma.role.findFirst({ where: { id: roleId } });
  if (!role) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  await prisma.rolePermission.deleteMany({ where: { roleId } });
  if (permissions.length > 0) {
    await prisma.rolePermission.createMany({ data: permissions.map(p => ({ roleId, module: p.module, action: p.action })) });
  }
  await auditWrite({ action: 'roles.permissions_updated', entityType: 'roles', entityId: roleId, after: { count: permissions.length } });
  return permissions.length;
}

export async function removeRole(roleId: string): Promise<void> {
  const prisma = getPrisma();
  const role = await prisma.role.findFirst({ where: { id: roleId } });
  if (!role) throw new HttpError('Rôle introuvable.', 404, 'not_found');
  if (role.isTemplate) throw new HttpError('Les rôles template ne peuvent pas être supprimés.', 400, 'bad_request');
  const members = await prisma.userRole.count({ where: { roleId } });
  if (members > 0) throw new HttpError('Rôle encore rattaché à des utilisateurs.', 400, 'bad_request');
  await prisma.role.delete({ where: { id: roleId } });
  await auditWrite({ action: 'roles.deleted', entityType: 'roles', entityId: roleId, before: { code: role.code, name: role.name } });
}
