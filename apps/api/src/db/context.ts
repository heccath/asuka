// Contexte de requête HTTP : chaque requête a sa propre connexion PostgreSQL
// (transaction + app.tenant_id). Les routes lisent la Db via getDb() (Drizzle)
// ou getPrisma() (Prisma).
//
// ARCHITECTURE :
//   getDb() → Drizzle(poolClient avec RLS) ✅ pour les opérations tenant-scopées
//   getPrisma() → PrismaClient singleton → Prisma sans RLS, filtre tenantId manuel
import type { PrismaClient } from '@prisma/client';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';

import { getRequestEstablishmentSlug, getRequestPool } from './establishment-context.js';
import { prismaFor } from './prisma-client.js';
import { requestContext } from './request-context.js';
import * as schema from './schema.js';

export { requestContext };

/** Drizzle Db scopée à la requête courante (transaction + tenant) ; sinon,
 *  Drizzle lié au pool de l'IMF résolue pour le contexte courant
 *  (establishmentContext — jobs multi-IMF), ou au pool par défaut en
 *  mono-IMF (comportement historique inchangé : getRequestPool() renvoie
 *  toujours le pool par défaut quand establishmentContext n'est pas posé). */
export function getDb(): NodePgDatabase<typeof schema> {
  const client = requestContext.getStore();
  if (client) {
    return drizzle(client, { schema });
  }
  return drizzle(getRequestPool(), { schema });
}

/**
 * Client Prisma de l'IMF résolue pour la requête courante (le singleton par
 * défaut en mono-IMF, comportement historique inchangé). Les opérations
 * tenant-scopées utilisent getDb() (Drizzle) pour le RLS ; getPrisma() reste
 * sans RLS, filtre tenantId manuel, comme avant le multi-IMF — seule la base
 * CIBLÉE change (docs/decisions-phase2.md, DEC-P0).
 *
 * ES-PRISMA-RLS (phase 4, decisions-phase4.md) : le client RLS-strict existe
 * (`getScopedPrisma()`, db/prisma-client.ts + db/scoped-pool.ts) mais
 * `getPrisma()` ne le route pas automatiquement ici — basculer CE point
 * d'entrée a été essayé et annulé : plusieurs appelants lancent une requête
 * Prisma en « fire-and-forget » APRÈS la réponse HTTP (ex.
 * `notifyNewUser(...).catch(...)` dans portal/service.ts, volontairement non
 * attendue pour ne jamais faire échouer la réponse). Le client RLS-strict
 * exige la connexion de la transaction HTTP encore ouverte ; une requête
 * exécutée après coup échoue (`ScopedPool.connect()` sans client en
 * contexte) — 65 tests l'ont confirmé. La migration se fait donc AU CAS PAR
 * CAS, appelant par appelant (`getScopedPrisma()` directement), jamais en
 * changeant ce point d'entrée partagé.
 */
export function getPrisma(): PrismaClient {
  return prismaFor(getRequestPool(), getRequestEstablishmentSlug());
}

/**
 * Résout l'id de l'opérateur UNIQUE (migration 0052, ADR-007).
 *
 * La table `operator` ne contient qu'une ligne (index `operator_singleton_idx`),
 * il n'y a donc plus de « tenant courant » à résoudre : on lit simplement
 * l'opérateur. La fonction est conservée car elle reste appelée par les
 * services pour des besoins de cohérence (et les filtres `tenantId` qui
 * restent dans les requêtes SQL brutes sont en train d'être retirés).
 */
export async function getTenantId(): Promise<string> {
  const db = getDb();
  const rows = await db.execute<{ id: string }>(sql`SELECT id::text FROM operator LIMIT 1`);
  const id = rows.rows[0]?.id;
  if (!id) {
    throw new Error(
      'Opérateur absent : la table `operator` est vide (lancez le seed ou `yarn workspace @repo/database seed`).'
    );
  }
  return id;
}
