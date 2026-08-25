// Contexte de requête HTTP : chaque requête a sa propre connexion PostgreSQL
// (transaction + app.tenant_id). Les routes lisent la Db via getDb() (Drizzle)
// ou getPrisma() (Prisma).
//
// ARCHITECTURE :
//   getDb() → Drizzle(poolClient avec RLS) ✅ pour les opérations tenant-scopées
//   getPrisma() → PrismaClient singleton ⚠️ pour les opérations hors scope RLS
//
// PrismaPg utilise le pool pg mais obtient ses propres PoolClients. Les requêtes
// Prisma ne voient PAS le RLS. Utilisez getDb() pour tout ce qui est tenant-scopé.
import { AsyncLocalStorage } from 'node:async_hooks';

import type { PrismaClient } from '@prisma/client';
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
 * PrismaClient singleton. Les opérations tenant-scopées doivent utiliser
 * getDb() (Drizzle) car PrismaPg a son propre pool qui ne voit pas le RLS.
 * getPrisma() est utile pour les opérations hors scope RLS (scripts, tests).
 */
export function getPrisma(): PrismaClient {
  return globalPrisma;
}
