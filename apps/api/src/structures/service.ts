// Service structures (Phase S1/S2 — plan-structures-agences.md).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';

export interface StructureView {
  id: string; parentId: string | null; type: string; name: string; zone: string | null; active: boolean;
}

function rowToView(row: { id: string; parentId: string | null; type: string; name: string; zone: string | null; deletedAt: Date | null }): StructureView {
  return { id: row.id, parentId: row.parentId, type: row.type, name: row.name, zone: row.zone, active: row.deletedAt === null };
}

export async function listStructures(): Promise<StructureView[]> {
  const db = getDb();
  // SQL function RLS complexe — doit rester sur Drizzle
  const rows = await db.execute<{ id: string; parent_id: string | null; type: string; name: string; zone: string | null; deleted_at: Date | null }>(sql`
    SELECT id, parent_id, type, name, zone, deleted_at FROM structures
    WHERE deleted_at IS NULL AND (app_current_structure() IS NULL OR id = ANY(app_visible_structures()))
    ORDER BY type, name`);
  return rows.rows.map(r => rowToView({ id: r.id, parentId: r.parent_id, type: r.type, name: r.name, zone: r.zone, deletedAt: r.deleted_at }));
}

export async function structureInScope(structureId: string): Promise<boolean> {
  const db = getDb();
  const res = await db.execute<{ ok: boolean }>(sql`SELECT EXISTS (SELECT 1 FROM unnest(app_visible_structures()) s WHERE s = ${structureId}::uuid) AS ok`);
  return res.rows[0]?.ok === true;
}

export interface StructureInput { name: string; type: string; zone?: string; parentId?: string | null; }
const VALID_TYPES = new Set(['siege', 'agence', 'point_de_service']);

export async function createStructure(input: StructureInput): Promise<StructureView> {
  const prisma = getPrisma();
  const db = getDb();
  if (!input.name.trim()) throw new HttpError('name est requis.', 400, 'bad_request');
  if (!VALID_TYPES.has(input.type)) throw new HttpError(`Type invalide : ${input.type}`, 400, 'bad_request');
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
  const parentId = input.parentId ?? (await db.execute<{ id: string | null }>(sql`SELECT app_current_structure()::text AS id`)).rows[0]?.id ?? null;

  const inserted = await prisma.structure.create({
    data: { tenantId, parentId, type: input.type as never, name: input.name.trim(), zone: input.zone?.trim() || null },
    select: { id: true },
  });

  await auditWrite({ action: 'structures.created', entityType: 'structures', entityId: inserted.id, after: { name: input.name.trim(), type: input.type, zone: input.zone?.trim() ?? null } });
  const row = await prisma.structure.findFirst({ where: { id: inserted.id } });
  return rowToView(row!);
}

export async function updateStructure(structureId: string, input: Partial<StructureInput>): Promise<StructureView> {
  const prisma = getPrisma();
  const current = await prisma.structure.findFirst({ where: { id: structureId } });
  if (!current) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (input.type && !VALID_TYPES.has(input.type)) throw new HttpError(`Type invalide : ${input.type}`, 400, 'bad_request');
  await prisma.structure.update({ where: { id: structureId }, data: { name: input.name?.trim() || undefined, type: (input.type as never) ?? undefined, zone: input.zone !== undefined ? input.zone.trim() || null : undefined, parentId: input.parentId !== undefined ? input.parentId : undefined, updatedAt: new Date() } });
  await auditWrite({ action: 'structures.updated', entityType: 'structures', entityId: structureId, before: { name: current.name, type: current.type, zone: current.zone }, after: { name: input.name?.trim(), type: input.type, zone: input.zone } });
  const row = await prisma.structure.findFirst({ where: { id: structureId } });
  return rowToView(row!);
}

export async function setStructureStatus(structureId: string, status: 'actif' | 'fermee', motif?: string): Promise<StructureView> {
  const prisma = getPrisma();
  const current = await prisma.structure.findFirst({ where: { id: structureId } });
  if (!current) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (status === 'fermee' && !motif?.trim()) throw new HttpError('motif est requis pour fermer une agence.', 400, 'bad_request');
  await prisma.structure.update({ where: { id: structureId }, data: { deletedAt: status === 'fermee' ? new Date() : null, updatedAt: new Date() } });
  await auditWrite({ action: status === 'fermee' ? 'structures.closed' : 'structures.reopened', entityType: 'structures', entityId: structureId, before: { active: current.deletedAt === null }, after: { active: status === 'actif', motif: motif?.trim() || null } });
  const row = await prisma.structure.findFirst({ where: { id: structureId } });
  return rowToView(row!);
}

export async function attachMember(structureId: string, userId: string): Promise<void> {
  const prisma = getPrisma();
  const structure = await prisma.structure.findFirst({ where: { id: structureId }, select: { id: true } });
  if (!structure) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (!(await structureInScope(structureId))) throw new HttpError('Structure hors de votre périmètre de consultation.', 400, 'bad_request');
  const result = await prisma.user.updateMany({ where: { id: userId }, data: { structureId, updatedAt: new Date() } });
  if (result.count === 0) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  await auditWrite({ action: 'structures.member_attached', entityType: 'users', entityId: userId, after: { structureId } });
}
