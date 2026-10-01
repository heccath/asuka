// Service d'audit (SP2-T1 — database-schema.md §11.4, security.md §3).
// Écrit dans audit_log via app_audit (SECURITY DEFINER — l'INSERT reste
// possible malgré la REVOKE ; le trigger 0006 interdit UPDATE/DELETE).
//
// L'acteur est DÉRIVÉ du contexte de la requête (posé par le middleware :
// app.user_id) : un appel dans une route authentifiée trace le bon acteur sans
// que le service ait à connaître req. Depuis 0053, `app_audit()` ne prend plus
// de tenant ; `audit_log` n'a plus ni `tenant_id` ni `structure_id`.
//
// HYBRIDE Drizzle/Prisma : utilise getDb() (Drizzle) pour appeler les fonctions
// SQL SECURITY DEFINER. Prisma peut aussi être utilisé via getPrisma() pour les
// opérations CRUD typées.
import { sql } from 'drizzle-orm';

import { getDb } from './context.js';

export interface AuditInput {
  /** Action, ex. 'clients.update', 'kyc.validate' (convention <entité>.<verbe>). */
  action: string;
  /** Entité concernée, ex. 'clients' (database-schema.md §11.4). */
  entityType: string;
  /** Identifiant de l'enregistrement concerné (NULL si pas d'objet). */
  entityId?: string | null;
  /** État avant (JSONB). */
  before?: unknown;
  /** État après (JSONB). */
  after?: unknown;
  /** Terminal (appareil, version de l'app) — NULL si non transmis. */
  terminal?: string | null;
}

function toJsonb(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

/**
 * Écrit une entrée d'audit dans la transaction courante (getDb()).
 * L'acteur provient du contexte de la requête (`app_current_user()`).
 * Hors requête HTTP (scripts, tests sans contexte), il vaut NULL : l'appelant
 * doit alors écrire via auth/service.ts, qui passe l'acteur en clair.
 *
 * La structure et l'impersonateur sont dérivés du contexte par `app_audit()`
 * lui-même (migration 0060) : inutile de les passer ici.
 */
export async function auditWrite(input: AuditInput): Promise<void> {
  const db = getDb();
  await db.execute(sql`
    SELECT app_audit(
      app_current_user(),
      ${input.action},
      ${input.entityType},
      ${input.entityId ?? null},
      ${input.terminal ?? null},
      CAST(${toJsonb(input.before)} AS jsonb),
      CAST(${toJsonb(input.after)} AS jsonb)
    )
  `);
}
