// Contexte de requête HTTP : chaque requête a sa propre connexion PostgreSQL
// (transaction + app.tenant_id). Les routes lisent la Db via getDb() (Drizzle)
// ou getPrisma() (Prisma).
//
// ARCHITECTURE :
//   getDb() → Drizzle(poolClient avec RLS) ✅ pour les opérations tenant-scopées
//   getPrisma() → PrismaClient singleton → Prisma sans RLS, filtre tenantId manuel
import { AsyncLocalStorage } from 'node:async_hooks';

import type { PrismaClient } from '@prisma/client';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';

import { db as poolDb } from './client.js';
import { prisma as globalPrisma } from './prisma-client.js';
import * as schema from './schema.js';

export const requestContext = new AsyncLocalStorage<PoolClient>();

/** Drizzle Db scopée à la requête courante (transaction + tenant), sinon pool global. */
export function getDb(): NodePgDatabase<typeof schema> {
  const client = requestContext.getStore();
  if (client) {
    return drizzle(client, { schema });
  }
  return poolDb;
}

/**
 * PrismaClient singleton. Les opérations tenant-scopées utilisent
 * getDb() (Drizzle) pour le RLS, ou getPrisma() avec filtre tenantId manuel.
 */
export function getPrisma(): PrismaClient {
  return globalPrisma;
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
