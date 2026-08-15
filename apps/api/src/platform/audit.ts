// Journal d'audit plateforme (migration 0020) — vue trans-tenant pour le super
// admin. Fonction SECURITY DEFINER app_platform_list_audit.
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';

import { raiseSqlError } from './onboarding.js';

export interface PlatformAuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorEmail: string | null;
  tenantCode: string | null;
  terminal: string | null;
  createdAt: string;
}

export async function listPlatformAudit(
  operatorId: string,
  tenantCode?: string,
  limit = 100
): Promise<PlatformAuditRow[]> {
  const db = getDb();
  let res: Awaited<ReturnType<typeof db.execute>>;
  try {
    res = await db.execute<Record<string, unknown>>(
      sql`SELECT id, action, entity_type AS "entityType", entity_id AS "entityId",
                 actor_email AS "actorEmail", tenant_code AS "tenantCode",
                 terminal, created_at AS "createdAt"
          FROM app_platform_list_audit(${operatorId}::uuid, ${tenantCode ?? null}, ${limit})`
    );
  } catch (err) {
    raiseSqlError(err);
  }
  return res.rows.map(r => ({
    id: String(r.id),
    action: String(r.action),
    entityType: String(r.entityType),
    entityId: r.entityId == null ? null : String(r.entityId),
    actorEmail: r.actorEmail == null ? null : String(r.actorEmail),
    tenantCode: r.tenantCode == null ? null : String(r.tenantCode),
    terminal: r.terminal == null ? null : String(r.terminal),
    createdAt: String(r.createdAt),
  }));
}
