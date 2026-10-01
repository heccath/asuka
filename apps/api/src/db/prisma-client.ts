// Singleton PrismaClient via @prisma/adapter-pg (pool pg partagé avec Drizzle).
//
// PrismaPg utilise le MÊME pool que Drizzle — donc le MÊME rôle applicatif
// `asuka_app`. En revanche PrismaPg obtient ses propres PoolClients via
// pool.connect(), donc les requêtes Prisma ne voient PAS le contexte posé par
// le middleware (`SET LOCAL` est transaction-local et ne se propage pas).
//
// Conséquence : une requête Prisma n'est PAS scopée par la structure
// courante. Pour toute lecture tenant-scopée, utilisez getDb() (Drizzle), qui
// réutilise le PoolClient du middleware et applique donc le RLS.
// getPrisma() est réservé aux opérations hors scopage (scripts, tests,
// données de référence comme le plan comptable).
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { pool } from './client.js';

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

function createPrismaClient(): PrismaClient {
  const adapter = new PrismaPg(pool);
  const Client = PrismaClient as unknown as new (opts?: Record<string, unknown>) => PrismaClient;
  return new Client({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;
