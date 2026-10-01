// Pool wrapper qui étend Pool nativement — PrismaPg accepte instanceof Pool.
// Le middleware bind le PoolClient via bindClient() avant chaque requête.
// connect() retourne le PoolClient bindé si disponible.
import { Pool, type PoolClient } from 'pg';

let scopedClient: PoolClient | null = null;

/**
 * Sous-classe de Pool qui intercepte connect() pour retourner
 * le PoolClient bindé par le middleware (même connexion RLS).
 *
 * IMPORTANT : ne pas appeler super.connect() en fallback — le scoped pool
 * n'a pas de propre connexion. Si aucun client n'est bindé, il faut utiliser
 * le pool original (client.ts) directement.
 */
export class ScopedPool extends Pool {
  constructor() {
    // Constructor vide — le pool n'a pas de propre connexion
    // PrismaPg vérifie juste instanceof Pool, pas la connexion
    super({ connectionString: 'postgresql://localhost/dummy', max: 0 });
  }

  override connect(): Promise<PoolClient> {
    if (scopedClient) return Promise.resolve(scopedClient);
    // Ne jamais appeler super.connect() — on n'a pas de connexion propre
    return Promise.reject(
      new Error(
        'ScopedPool.connect() called without a bound client. ' +
          'The middleware must call bindClient() before any Prisma query.'
      )
    );
  }

  // release() n'est pas overridé car le middleware gère la libération
  // du PoolClient via client.release() directement.
}

/**
 * Binder le PoolClient du middleware au ScopedPool.
 * PrismaPg appellera connect() et obtiendra ce client.
 */
export function bindClient(client: PoolClient) {
  scopedClient = client;
}

/**
 * Débinder le PoolClient (après COMMIT/ROLLBACK).
 */
export function unbindClient() {
  scopedClient = null;
}

// Instance singleton — PrismaPg l'utilise comme "pool"
export const scopedPool = new ScopedPool();
