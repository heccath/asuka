// Contexte de requête HTTP : chaque requête a sa propre connexion PostgreSQL
// (transaction + app.tenant_id). Les routes lisent la Db via getDb() pour que
// leurs requêtes restent DANS la transaction et le scopage du tenant.
import { AsyncLocalStorage } from 'node:async_hooks';

import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { PoolClient } from 'pg';

import { db as poolDb } from './client.js';
import * as schema from './schema.js';

export const requestContext = new AsyncLocalStorage<PoolClient>();

/** Db Drizzle scopée à la requête courante (transaction + tenant), sinon pool. */
export function getDb(): NodePgDatabase<typeof schema> {
  const client = requestContext.getStore();
  if (client) {
    return drizzle(client, { schema });
  }
  return poolDb;
}
