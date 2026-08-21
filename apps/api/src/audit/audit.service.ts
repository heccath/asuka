// Journal d'audit BO (opérateur) — lecture du journal d'audit pour un
// utilisateur donné, scopé RLS tenant. Pas de fonction SECURITY DEFINER
// nécessaire : la requête passe par asuka_app avec le contexte tenant.
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';

export interface UserAuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  terminal: string | null;
  impersonatedBy: string | null;
  createdAt: string;
}

export async function listUserAudit(
  userId: string,
  limit = 100
): Promise<UserAuditRow[]> {
  const db = getDb();
  const res = await db.execute<Record<string, unknown>>(
    sql`SELECT id, action, entity_type AS "entityType", entity_id AS "entityId",
               before, after, terminal,
               impersonated_by AS "impersonatedBy",
               created_at AS "createdAt"
        FROM audit_log
        WHERE user_id = ${userId}::uuid
        ORDER BY created_at DESC
        LIMIT ${Math.min(limit, 500)}`
  );
  return res.rows.map(r => ({
    id: String(r.id),
    action: String(r.action),
    entityType: String(r.entityType),
    entityId: r.entityId == null ? null : String(r.entityId),
    before: r.before ?? null,
    after: r.after ?? null,
    terminal: r.terminal == null ? null : String(r.terminal),
    impersonatedBy: r.impersonatedBy == null ? null : String(r.impersonatedBy),
    createdAt: String(r.createdAt),
  }));
}
