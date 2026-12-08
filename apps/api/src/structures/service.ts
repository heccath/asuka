// Service structures (Phase S1/S2 — plan-structures-agences.md).
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { eq, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { structures, users } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

export interface StructureView {
  id: string;
  parentId: string | null;
  type: string;
  name: string;
  zone: string | null;
  active: boolean;
}

function rowToView(row: {
  id: string;
  parentId: string | null;
  type: string;
  name: string;
  zone: string | null;
  deletedAt: Date | null;
}): StructureView {
  return {
    id: row.id,
    parentId: row.parentId,
    type: row.type,
    name: row.name,
    zone: row.zone,
    active: row.deletedAt === null,
  };
}

export async function listStructures(): Promise<StructureView[]> {
  const db = getDb();
  const rows = await db.execute<{
    id: string;
    parent_id: string | null;
    type: string;
    name: string;
    zone: string | null;
    deleted_at: Date | null;
  }>(sql`
    SELECT id, parent_id, type, name, zone, deleted_at FROM structures
    WHERE deleted_at IS NULL AND (app_current_structure() IS NULL OR id = ANY(app_visible_structures()))
    ORDER BY type, name`);
  return rows.rows.map(r =>
    rowToView({
      id: r.id,
      parentId: r.parent_id,
      type: r.type,
      name: r.name,
      zone: r.zone,
      deletedAt: r.deleted_at,
    })
  );
}

export async function structureInScope(structureId: string): Promise<boolean> {
  const db = getDb();
  // Aligné sur la RLS (migration 0005) : sans structure de rattachement (niveau opérateur),
  // aucune restriction — le périmètre est tout le tenant. Sinon, l'arbre de la structure.
  const res = await db.execute<{ ok: boolean }>(
    sql`SELECT (app_current_structure() IS NULL)
             OR EXISTS (SELECT 1 FROM unnest(app_visible_structures()) s WHERE s = ${structureId}::uuid) AS ok`
  );
  return res.rows[0]?.ok === true;
}

export interface StructureInput {
  name: string;
  type: string;
  zone?: string;
  parentId?: string | null;
}
const VALID_TYPES = new Set(['siege', 'agence', 'point_de_service']);

export async function createStructure(input: StructureInput): Promise<StructureView> {
  const db = getDb();
  if (!input.name.trim()) throw new HttpError('name est requis.', 400, 'bad_request');
  if (!VALID_TYPES.has(input.type))
    throw new HttpError(`Type invalide : ${input.type}`, 400, 'bad_request');
  let parentId =
    input.parentId ??
    (await db.execute<{ id: string | null }>(sql`SELECT app_current_structure()::text AS id`))
      .rows[0]?.id ??
    null;

  // BUG B21 (campagne de recette) : le formulaire « Ajouter une structure »
  // n'envoie jamais `parentId`, et le seul créateur réaliste (`super_admin`)
  // n'a par construction aucune structure posée — `parentId` résolvait donc
  // systématiquement à `null` pour TOUTE agence créée via l'IHM normale,
  // cassant la cascade `app_visible_structures()` pour tout acteur Siège
  // (`dg` ne pouvait plus voter/agir sur les demandes de crédit, clients,
  // caisse ou épargne de ces agences). Seul le siège racine peut
  // légitimement n'avoir aucun parent (opérateur unique, ADR-007) ; toute
  // agence/point de service sans parent explicite est rattaché au siège.
  if (!parentId && input.type !== 'siege') {
    const siege = await db.execute<{ id: string }>(sql`
      SELECT id FROM structures WHERE type = 'siege' AND deleted_at IS NULL ORDER BY created_at LIMIT 1
    `);
    parentId = siege.rows[0]?.id ?? null;
  }

  const rows = await db
    .insert(structures)
    .values({
      parentId: parentId ?? null,
      type: input.type as 'siege' | 'agence' | 'point_de_service',
      name: input.name.trim(),
      zone: input.zone?.trim() || null,
    })
    .returning();
  const inserted = rows[0];

  await auditWrite({
    action: 'structures.created',
    entityType: 'structures',
    entityId: inserted.id,
    after: { name: input.name.trim(), type: input.type, zone: input.zone?.trim() ?? null },
  });
  return rowToView({
    id: inserted.id,
    parentId: inserted.parentId,
    type: inserted.type,
    name: inserted.name,
    zone: inserted.zone,
    deletedAt: inserted.deletedAt,
  });
}

export async function updateStructure(
  structureId: string,
  input: Partial<StructureInput>
): Promise<StructureView> {
  const db = getDb();
  const currentRows = await db
    .select()
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  const current = currentRows[0];
  if (!current) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (input.type && !VALID_TYPES.has(input.type))
    throw new HttpError(`Type invalide : ${input.type}`, 400, 'bad_request');
  await db
    .update(structures)
    .set({
      ...(input.name ? { name: input.name.trim() } : {}),
      ...(input.type ? { type: input.type as 'siege' | 'agence' | 'point_de_service' } : {}),
      ...(input.zone !== undefined ? { zone: input.zone.trim() || null } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
      updatedAt: new Date(),
    })
    .where(eq(structures.id, structureId));
  await auditWrite({
    action: 'structures.updated',
    entityType: 'structures',
    entityId: structureId,
    before: { name: current.name, type: current.type, zone: current.zone },
    after: { name: input.name?.trim(), type: input.type, zone: input.zone },
  });
  const updatedRows = await db
    .select()
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  return rowToView(updatedRows[0]);
}

export async function setStructureStatus(
  structureId: string,
  status: 'actif' | 'fermee',
  motif?: string
): Promise<StructureView> {
  const db = getDb();
  const currentRows = await db
    .select()
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  const current = currentRows[0];
  if (!current) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (status === 'fermee' && !motif?.trim())
    throw new HttpError('motif est requis pour fermer une agence.', 400, 'bad_request');
  await db
    .update(structures)
    .set({
      deletedAt: status === 'fermee' ? new Date() : null,
      updatedAt: new Date(),
    })
    .where(eq(structures.id, structureId));
  await auditWrite({
    action: status === 'fermee' ? 'structures.closed' : 'structures.reopened',
    entityType: 'structures',
    entityId: structureId,
    before: { active: current.deletedAt === null },
    after: { active: status === 'actif', motif: motif?.trim() || null },
  });
  const updatedRows = await db
    .select()
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  return rowToView(updatedRows[0]);
}

export async function attachMember(structureId: string, userId: string): Promise<void> {
  const db = getDb();
  const structureRows = await db
    .select({ id: structures.id })
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  if (!structureRows[0]) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (!(await structureInScope(structureId)))
    throw new HttpError('Structure hors de votre périmètre de consultation.', 400, 'bad_request');
  const result = await db
    .update(users)
    .set({ structureId, updatedAt: new Date() })
    .where(eq(users.id, userId));
  if (result.rowCount === 0) throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  await auditWrite({
    action: 'structures.member_attached',
    entityType: 'users',
    entityId: userId,
    after: { structureId },
  });
}
