// Service structures (Phase S1/S2 — plan-structures-agences.md) : agences et
// points de service de l'opérateur. Requêtes scopées RLS tenant (getDb) ;
// gates parametrage.lire / parametrage.configurer. La fermeture est un soft
// delete (deleted_at) — l'agence disparaît des vues et du sélecteur.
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

function rowToView(row: typeof structures.$inferSelect): StructureView {
  return {
    id: row.id,
    parentId: row.parentId,
    type: row.type,
    name: row.name,
    zone: row.zone,
    active: row.deletedAt === null,
  };
}

/** Structures visibles par l'utilisateur (RLS tenant + sous-arbre structure).
 *  Un chef d'agence ne voit que sa propre agence (et ses éventuels points de
 *  service) — S5.3 ; le DG au siège voit tout le réseau. */
export async function listStructures(): Promise<StructureView[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(structures)
    .where(sql`${structures.deletedAt} IS NULL AND (
      app_current_structure() IS NULL
      OR ${structures.id} = ANY(app_visible_structures())
    )`)
    .orderBy(structures.type, structures.name);
  return rows.map(rowToView);
}

/** Le périmètre demandé est-il dans le sous-arbre visible de l'utilisateur ? */
export async function structureInScope(structureId: string): Promise<boolean> {
  const db = getDb();
  const res = await db.execute<{ ok: boolean }>(
    sql`SELECT EXISTS (
          SELECT 1 FROM unnest(app_visible_structures()) s WHERE s = ${structureId}::uuid
        ) AS ok`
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
  if (!VALID_TYPES.has(input.type)) {
    throw new HttpError(`Type de structure invalide : ${input.type}`, 400, 'bad_request');
  }
  const tenantId = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

  // Sans parent explicite, l'agence se rattache à la structure courante de
  // l'utilisateur (le siège pour un DG) — sinon elle serait hors de l'arbre
  // visible et inutilisable (RLS 0005).
  const parentId =
    input.parentId ??
    (await db.execute<{ id: string | null }>(sql`SELECT app_current_structure()::text AS id`)).rows[0]
      ?.id ??
    null;

  const inserted = await db
    .insert(structures)
    .values({
      tenantId,
      parentId,
      type: input.type as typeof structures.$inferSelect.type,
      name: input.name.trim(),
      zone: input.zone?.trim() || null,
    })
    .returning({ id: structures.id });

  await auditWrite({
    action: 'structures.created',
    entityType: 'structures',
    entityId: inserted[0].id,
    after: { name: input.name.trim(), type: input.type, zone: input.zone?.trim() ?? null },
  });

  const [row] = await db.select().from(structures).where(eq(structures.id, inserted[0].id)).limit(1);
  return rowToView(row);
}

export async function updateStructure(
  structureId: string,
  input: Partial<StructureInput>
): Promise<StructureView> {
  const db = getDb();
  const [current] = await db.select().from(structures).where(eq(structures.id, structureId)).limit(1);
  if (!current) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (input.type && !VALID_TYPES.has(input.type)) {
    throw new HttpError(`Type de structure invalide : ${input.type}`, 400, 'bad_request');
  }
  await db
    .update(structures)
    .set({
      name: input.name?.trim() || undefined,
      type: (input.type as typeof structures.$inferSelect.type) ?? undefined,
      zone: input.zone !== undefined ? input.zone.trim() || null : undefined,
      parentId: input.parentId !== undefined ? input.parentId : undefined,
      updatedAt: sql`now()`,
    })
    .where(eq(structures.id, structureId));

  await auditWrite({
    action: 'structures.updated',
    entityType: 'structures',
    entityId: structureId,
    before: { name: current.name, type: current.type, zone: current.zone },
    after: { name: input.name?.trim(), type: input.type, zone: input.zone },
  });

  const [row] = await db.select().from(structures).where(eq(structures.id, structureId)).limit(1);
  return rowToView(row);
}

/** Ferme (soft delete) ou rouvre une agence — motif tracé. */
export async function setStructureStatus(
  structureId: string,
  status: 'actif' | 'fermee',
  motif?: string
): Promise<StructureView> {
  const db = getDb();
  const [current] = await db.select().from(structures).where(eq(structures.id, structureId)).limit(1);
  if (!current) throw new HttpError('Structure introuvable.', 404, 'not_found');
  if (status === 'fermee' && !motif?.trim()) {
    throw new HttpError('motif est requis pour fermer une agence.', 400, 'bad_request');
  }
  await db
    .update(structures)
    .set({ deletedAt: status === 'fermee' ? sql`now()` : null, updatedAt: sql`now()` })
    .where(eq(structures.id, structureId));

  await auditWrite({
    action: status === 'fermee' ? 'structures.closed' : 'structures.reopened',
    entityType: 'structures',
    entityId: structureId,
    before: { active: current.deletedAt === null },
    after: { active: status === 'actif', motif: motif?.trim() || null },
  });

  const [row] = await db.select().from(structures).where(eq(structures.id, structureId)).limit(1);
  return rowToView(row);
}

/** Rattache un utilisateur à une structure (transfert — RG-S5). */
export async function attachMember(
  structureId: string,
  userId: string
): Promise<void> {
  const db = getDb();
  const [structure] = await db
    .select({ id: structures.id })
    .from(structures)
    .where(eq(structures.id, structureId))
    .limit(1);
  if (!structure) throw new HttpError('Structure introuvable.', 404, 'not_found');
  // Garde explicite : sans elle, l'update des users échouerait sur le
  // WITH CHECK RLS (structure hors de l'arbre visible) → 500 brut.
  if (!(await structureInScope(structureId))) {
    throw new HttpError('Structure hors de votre périmètre de consultation.', 400, 'bad_request');
  }

  const updated = await db
    .update(users)
    .set({ structureId, updatedAt: sql`now()` })
    .where(eq(users.id, userId));
  if (updated.rowCount === 0) {
    throw new HttpError('Utilisateur introuvable.', 404, 'not_found');
  }

  await auditWrite({
    action: 'structures.member_attached',
    entityType: 'users',
    entityId: userId,
    after: { structureId },
  });
}
