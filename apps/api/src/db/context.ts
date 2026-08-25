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
 * Résout le tenantId courant via la fonction SQL (RLS).
 * Nécessaire quand on utilise Prisma (qui n'a pas le RLS) pour filtrer
 * manuellement les données du tenant.
 *
 * Utilisation :
 *   const tenantId = await getTenantId();
 *   const rows = await getPrisma().someModel.findMany({ where: { tenantId } });
 */
export async function getTenantId(): Promise<string> {
  const db = getDb();
  const rows = await db.execute<{ id: string }>(
    sql`SELECT app_current_tenant()::text AS id`
  );
  const id = rows.rows[0]?.id;
  if (!id) throw new Error('Tenant non résolu (requête hors contexte tenant).');
  return id;
}
