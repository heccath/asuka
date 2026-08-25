// Singleton PrismaClient via @prisma/adapter-pg (pool pg partagé avec Drizzle).
//
// PrismaPg utilise le MÊME pool que Drizzle. Cependant, PrismaPg obtient
// ses propres PoolClients via pool.connect(), donc les requêtes Prisma ne
// voient PAS le RLS du middleware tenant (SET LOCAL est transaction-local).
//
// Pour les opérations tenant-scopées, utilisez getDb() (Drizzle) — il utilise
// le PoolClient du middleware avec le RLS activé.
// getPrisma() est utile pour les opérations hors scope RLS (scripts, tests,
// opérations plateforme non tenant-scopées).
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
