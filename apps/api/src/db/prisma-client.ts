// PrismaClient via @prisma/adapter-pg (pool pg — PLAN-P3-pools, phase 3).
//
// PrismaPg utilise un pool `pg`, pas forcément celui de Drizzle — donc pas
// forcément le MÊME rôle applicatif « transaction » que le middleware tenant.
// PrismaPg obtient ses propres PoolClients via pool.connect(), donc les
// requêtes Prisma ne voient PAS le contexte posé par le middleware
// (`SET LOCAL` est transaction-local et ne se propage pas).
//
// Conséquence : une requête Prisma n'est PAS scopée par la structure
// courante. Pour toute lecture tenant-scopée, utilisez getDb() (Drizzle), qui
// réutilise le PoolClient du middleware et applique donc le RLS.
// getPrisma() est réservé aux opérations hors scopage (scripts, tests,
// données de référence comme le plan comptable). C'est un choix
// d'architecture antérieur à cette session, PAS modifié par le multi-IMF
// (voir docs/decisions-phase2.md, DEC-P0 : le brancher sur scoped-pool.ts
// pour le rendre RLS-strict est un chantier séparé, ES-PRISMA-RLS, phase 4).
//
// Ce que le multi-IMF EXIGE, en revanche : que `getPrisma()` cible la bonne
// BASE. Sans ça, login/reset/invite/impersonation (qui utilisent Prisma —
// auth/service.ts) continueraient de lire l'IMF par défaut quel que soit le
// slug demandé. D'où un client Prisma PAR POOL (donc par IMF), mis en cache,
// plutôt qu'un singleton unique.
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import type { Pool } from 'pg';

import { pool as defaultPool } from './client.js';
import { scopedPool } from './scoped-pool.js';

const globalForPrisma = globalThis as unknown as {
  prismaDefault?: PrismaClient;
  prismaBySlug?: Map<string, PrismaClient>;
};

function createPrismaClient(pool: Pool): PrismaClient {
  const adapter = new PrismaPg(pool);
  const Client = PrismaClient as unknown as new (opts?: Record<string, unknown>) => PrismaClient;
  return new Client({
    adapter,
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

/** Client Prisma du pool par défaut — mono-IMF (comportement historique). */
export const prisma = globalForPrisma.prismaDefault ?? createPrismaClient(defaultPool);
if (process.env.NODE_ENV !== 'production') globalForPrisma.prismaDefault = prisma;

const prismaBySlug = globalForPrisma.prismaBySlug ?? new Map<string, PrismaClient>();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prismaBySlug = prismaBySlug;

/**
 * Client Prisma du pool `targetPool`. Renvoie le singleton par défaut quand
 * `targetPool` est le pool par défaut (cas mono-IMF, et cas multi-IMF sans
 * IMF résolue) — un client par IMF sinon, mis en cache indéfiniment (le
 * nombre d'IMF reste petit, 3 à 5 au démarrage).
 */
export function prismaFor(targetPool: Pool, slug: string | null): PrismaClient {
  if (!slug || targetPool === defaultPool) return prisma;
  const cached = prismaBySlug.get(slug);
  if (cached) return cached;
  const created = createPrismaClient(targetPool);
  prismaBySlug.set(slug, created);
  return created;
}

// ES-PRISMA-RLS (phase 4) : client Prisma RLS-strict, branché sur
// scoped-pool.ts — connect() y renvoie le PoolClient de la transaction HTTP
// courante (requestContext), donc les mêmes `app_set_current_structure/user`
// que getDb() (Drizzle). N'est utilisé par getPrisma() (db/context.ts) que
// lorsqu'une transaction HTTP est ouverte ; un seul singleton suffit (le
// scopage par IMF ne s'applique pas ici : la connexion vient déjà du bon
// pool, résolu par tenantMiddleware avant que la transaction ne s'ouvre).
let scopedPrisma: PrismaClient | undefined;

function createScopedPrismaClient(): PrismaClient {
  const client = createPrismaClient(scopedPool);
  // Garde ES-PRISMA-RLS : $transaction() exigerait une connexion propre (BEGIN
  // imbriqué) ou relâcherait la connexion partagée au COMMIT/ROLLBACK interne
  // (scoped-pool.ts) — les deux corrompent la transaction HTTP déjà ouverte
  // par tenantMiddleware. On le bloque par un message clair plutôt que de
  // laisser Postgres ou le pool renvoyer une erreur opaque.
  return new Proxy(client, {
    get(target, prop) {
      if (prop === '$transaction') {
        return () => {
          throw new Error(
            'prisma.$transaction() est interdit sur le client RLS-strict (ES-PRISMA-RLS) : ' +
              'la transaction HTTP est déjà ouverte par tenantMiddleware sur cette connexion. ' +
              'Utilisez getDb() (Drizzle) ou enchaînez les requêtes Prisma séquentiellement.'
          );
        };
      }
      const value: unknown = Reflect.get(target, prop);
      if (typeof value === 'function') {
        return (value as (...args: unknown[]) => unknown).bind(target);
      }
      return value;
    },
  });
}

export function getScopedPrisma(): PrismaClient {
  if (!scopedPrisma) scopedPrisma = createScopedPrismaClient();
  return scopedPrisma;
}
