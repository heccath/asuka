// Service groupes solidaires (D4) : ajout et retrait de membres avec historique.
import { and, eq, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { groupMembers, solidaryGroups } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

export const MIN_MEMBERS = 3;
export const MAX_MEMBERS = 20;

async function loadGroup(id: string): Promise<typeof solidaryGroups.$inferSelect> {
  const rows = await getDb()
    .select()
    .from(solidaryGroups)
    .where(eq(solidaryGroups.id, id))
    .limit(1);
  if (!rows[0]) throw new HttpError('Groupe introuvable.', 404, 'not_found');
  return rows[0];
}

async function countActive(groupId: string): Promise<number> {
  const r = await getDb().execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM group_members WHERE group_id = ${groupId}::uuid AND status = 'actif'`
  );
  return r.rows[0]?.n ?? 0;
}

async function recordEvent(
  groupId: string,
  clientId: string,
  event: 'ajout' | 'retrait',
  by: string | null,
  reason?: string | null,
  role?: string | null
): Promise<void> {
  await getDb().execute(sql`
    INSERT INTO group_member_events (group_id, client_id, event, reason, role, created_by)
    VALUES (${groupId}::uuid, ${clientId}::uuid, ${event}, ${reason ?? null}, ${role ?? null}, ${by}::uuid)`);
}

/** Historique d'ajouts et de retraits, du plus récent au plus ancien. */
export async function memberHistory(groupId: string): Promise<Record<string, unknown>[]> {
  await loadGroup(groupId);
  const r = await getDb().execute(sql`
    SELECT e.id, e.client_id, e.event, e.reason, e.role, e.created_at,
           COALESCE(c.last_name, '') AS last_name, COALESCE(c.first_name, '') AS first_name
      FROM group_member_events e LEFT JOIN clients c ON c.id = e.client_id
     WHERE e.group_id = ${groupId}::uuid ORDER BY e.created_at DESC, e.id`);
  return r.rows.map(e => ({
    id: e.id,
    clientId: e.client_id,
    event: e.event,
    reason: e.reason,
    role: e.role,
    at: e.created_at,
    lastName: e.last_name,
    firstName: e.first_name,
  }));
}

/** Encours solidaire non soldé du groupe (colonne `contracts.group_id` posée par le lien crédit ↔ groupe). */
async function solidaryOutstanding(groupId: string): Promise<number> {
  const col = await getDb().execute<{ ok: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'contracts'
                      AND column_name = 'group_id') AS ok`);
  if (!col.rows[0]?.ok) return 0;
  const r = await getDb().execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM contracts
     WHERE group_id = ${groupId}::uuid AND status IN ('actif', 'impaye', 'contentieux')`);
  return r.rows[0]?.n ?? 0;
}

export async function addMember(
  groupId: string,
  clientId: string,
  role: string | null,
  by: string | null
): Promise<Record<string, unknown>> {
  const db = getDb();
  const group = await loadGroup(groupId);
  if (group.status === 'cloture') throw new HttpError('Le groupe est clôturé.', 409, 'conflict');
  if (!clientId) throw new HttpError('clientId est requis.', 400, 'bad_request');
  if ((await countActive(groupId)) >= MAX_MEMBERS)
    throw new HttpError(`Maximum de ${MAX_MEMBERS} membres atteint.`, 400, 'bad_request');
  const c = await db.execute<{ kyc_status: string; aml_status: string }>(
    sql`SELECT kyc_status, aml_status FROM clients WHERE id = ${clientId}::uuid AND deleted_at IS NULL`
  );
  if (!c.rows[0]) throw new HttpError('Client introuvable.', 404, 'not_found');
  if (c.rows[0].aml_status === 'gel')
    throw new HttpError('Client gelé (LCB-FT) : adhésion refusée.', 422, 'eligibility_failed');
  const existing = await db
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.clientId, clientId)))
    .limit(1);
  let member: typeof groupMembers.$inferSelect;
  if (existing[0]) {
    if (existing[0].status === 'actif')
      throw new HttpError('Ce client est déjà membre du groupe.', 409, 'conflict');
    // Ancien membre retiré : il réintègre le groupe (la trace reste dans l'historique).
    const upd = await db
      .update(groupMembers)
      .set({ status: 'actif', leftAt: null, leftReason: null, joinedAt: new Date(), role })
      .where(eq(groupMembers.id, existing[0].id))
      .returning();
    member = upd[0];
  } else {
    const ins = await db.insert(groupMembers).values({ groupId, clientId, role }).returning();
    member = ins[0];
  }
  await recordEvent(groupId, clientId, 'ajout', by, null, role);
  await auditWrite({
    entityType: 'group_members',
    entityId: member.id,
    action: 'group.member_added',
    after: { groupId, clientId, role },
  });
  return { ...member };
}

export async function removeMember(
  groupId: string,
  clientId: string,
  reason: string,
  by: string | null
): Promise<Record<string, unknown>> {
  const db = getDb();
  const group = await loadGroup(groupId);
  if (group.status === 'cloture') throw new HttpError('Le groupe est clôturé.', 409, 'conflict');
  const motif = reason.trim();
  if (!motif) throw new HttpError('Le motif du retrait est requis.', 400, 'bad_request');
  const rows = await db
    .select()
    .from(groupMembers)
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.clientId, clientId)))
    .limit(1);
  if (!rows[0] || rows[0].status !== 'actif')
    throw new HttpError('Ce client n’est pas membre actif du groupe.', 404, 'not_found');
  if ((await countActive(groupId)) <= MIN_MEMBERS)
    throw new HttpError(
      `Retrait impossible : un groupe solidaire garde au moins ${MIN_MEMBERS} membres.`,
      409,
      'conflict'
    );
  if ((await solidaryOutstanding(groupId)) > 0)
    throw new HttpError(
      'Retrait impossible : un encours solidaire du groupe n’est pas soldé.',
      409,
      'conflict'
    );
  const upd = await db
    .update(groupMembers)
    .set({ status: 'retire', leftAt: new Date(), leftReason: motif })
    .where(eq(groupMembers.id, rows[0].id))
    .returning();
  await recordEvent(groupId, clientId, 'retrait', by, motif, rows[0].role);
  await auditWrite({
    entityType: 'group_members',
    entityId: rows[0].id,
    action: 'group.member_removed',
    before: { status: 'actif' },
    after: { status: 'retire', reason: motif },
  });
  return { ...upd[0] };
}
