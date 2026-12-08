// Pool + slug résolus pour la requête courante (PLAN-P3-connexions). Distinct
// de `requestContext` (db/context.ts, qui porte le PoolClient DE LA
// TRANSACTION une fois celle-ci ouverte) : celui-ci porte le Pool AVANT toute
// transaction, pour les usages qui lisent `pool` directement hors de getDb()
// (auth, OTP client, jobs) et doivent pourtant cibler la bonne IMF, et pour
// que `signAccessToken`/`signClientToken` sachent quel `est` embarquer dans
// le jeton qu'ils émettent.
//
// Mono-IMF (ASUKA_CONTROL_URL absent) : jamais posé — getRequestPool()
// renvoie toujours le pool par défaut, comportement historique inchangé.
import { AsyncLocalStorage } from 'node:async_hooks';

import type { Pool } from 'pg';

import { pool as defaultPool } from './client.js';

interface EstablishmentStore {
  pool: Pool;
  slug: string;
}

export const establishmentContext = new AsyncLocalStorage<EstablishmentStore>();

/** Pool de l'IMF résolue pour la requête courante, ou le pool par défaut. */
export function getRequestPool(): Pool {
  return establishmentContext.getStore()?.pool ?? defaultPool;
}

/** Slug de l'IMF résolue pour la requête courante, ou `null` (mono-IMF, ou
 *  route sans IMF connue). C'est cette valeur que `signAccessToken` et
 *  `signClientToken` embarquent dans le jeton émis. */
export function getRequestEstablishmentSlug(): string | null {
  return establishmentContext.getStore()?.slug ?? null;
}
