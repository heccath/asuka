// Pool wrapper qui étend Pool nativement — PrismaPg accepte instanceof Pool.
// ES-PRISMA-RLS (phase 4, docs/decisions-phase2.md DEC-P0) : branche Prisma
// sur la MÊME connexion que la transaction HTTP (`requestContext`,
// tenantMiddleware), pour qu'il voie le RLS posé par
// `app_set_current_structure/user` — au lieu de sa propre connexion hors
// transaction qui contournait tout.
import { Pool, type PoolClient } from 'pg';

import { requestContext } from './request-context.js';

/**
 * Sous-classe de Pool qui intercepte connect() pour retourner le PoolClient
 * de la transaction HTTP courante (lu dans `requestContext`), avec son
 * release() neutralisé.
 *
 * IMPORTANT : ne pas appeler super.connect() en fallback — le scoped pool
 * n'a pas de propre connexion. Si aucune transaction HTTP n'est ouverte,
 * c'est que l'appelant n'aurait pas dû demander le client RLS-strict
 * (`getPrisma()` ne le fait que lorsque `requestContext.getStore()` existe).
 */
export class ScopedPool extends Pool {
  constructor() {
    // Constructor vide — le pool n'a pas de propre connexion.
    // PrismaPg vérifie juste instanceof Pool, pas la connexion.
    super({ connectionString: 'postgresql://localhost/dummy', max: 0 });
  }

  override connect(): Promise<PoolClient> {
    const client = requestContext.getStore();
    if (!client) {
      return Promise.reject(
        new Error(
          'ScopedPool.connect() appelé hors transaction HTTP : aucun client dans requestContext. ' +
            'getPrisma() ne doit demander ce pool que lorsque requestContext.getStore() existe.'
        )
      );
    }
    return Promise.resolve(withNeutralizedRelease(client));
  }
}

// Neutralisation de release() (DEC-P0, phase 2 → phase 4) : Pool.query() et
// PgTransaction.commit()/rollback() de l'adaptateur @prisma/adapter-pg
// appellent client.release() en interne sur le PoolClient qu'ils ont obtenu
// via connect(). Ce PoolClient est ICI le même objet que celui que
// tenantMiddleware relâchera lui-même en fin de requête (voir
// middleware/tenant.ts) : si Prisma le relâchait en cours de route, la
// transaction partagée avec Drizzle (getDb()) serait rendue au pool en
// PLEINE requête — connexion suivante corrompue (session vars d'un autre
// client). tenantMiddleware appelle release() sur l'objet `client` ORIGINAL
// (jamais sur ce proxy), donc neutraliser release() ici ne touche pas sa
// propre libération en fin de requête.
//
// Les méthodes sont renvoyées liées (`bind(target)`) plutôt que laissées
// s'exécuter avec `this = proxy` (comportement par défaut d'un appel
// `proxy.methode()`) : le PoolClient de `pg` maintient un état interne sur
// `this` (file d'attente des requêtes, etc.) — l'exécuter avec le mauvais
// `this` le corromprait silencieusement. Un seul proxy par client (WeakMap)
// pour rester un objet stable pendant la requête.
const neutralized = new WeakMap<PoolClient, PoolClient>();

function withNeutralizedRelease(client: PoolClient): PoolClient {
  const cached = neutralized.get(client);
  if (cached) return cached;
  const proxy = new Proxy(client, {
    get(target, prop) {
      if (prop === 'release') return () => undefined;
      const value: unknown = Reflect.get(target, prop);
      if (typeof value === 'function') {
        return (value as (...args: unknown[]) => unknown).bind(target);
      }
      return value;
    },
    set(target, prop, value) {
      (target as unknown as Record<PropertyKey, unknown>)[prop] = value;
      return true;
    },
  });
  neutralized.set(client, proxy);
  return proxy;
}

// Instance singleton — PrismaPg l'utilise comme "pool".
export const scopedPool = new ScopedPool();
