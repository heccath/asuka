// Client PostgreSQL + Drizzle (ADR-001 : query builder typé, migrations SQL).
//
// ⚠️ L'API se connecte avec le rôle APPLICATIF `asuka_app`, c'est-à-dire
//    `APP_DATABASE_URL` — jamais `DATABASE_URL` (rôle `postgres`, superuser).
// C'est ce rôle qui applique la RLS par structure. Connecter l'API en
// superuser reviendrait à désactiver silencieusement toute l'isolation de
// l'opérateur (migration 0057 : 54 tables protégées).
//
// La convention du dépôt (inchangée depuis le multi-tenant) est :
//   DATABASE_URL     → admin, pour migrate.mjs / seed.mjs / les tests ;
//   APP_DATABASE_URL → applicatif, pour l'API et le pool applicatif.
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import { connectionStringForDatabase, isMultiImf, resolveEstablishment } from './establishments.js';
import * as schema from './schema.js';

const { Pool } = pg;

export const connectionString =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

/** Options de pool communes (BUG-1-002 : toutes les sessions applicatives sont
 *  épinglées en UTC — sans cela, `operation_date` (default now()) est écrite
 *  à la date UTC mais `CURRENT_DATE` est évaluée dans le fuseau du serveur
 *  (Europe/Paris en dev) → solde théorique de clôture faux autour de minuit
 *  local. Les bornes de dates SQL (aging, contentieux, KYC) suivent la même
 *  référence — l'affichage local reste du ressort du front. */
const POOL_OPTIONS = { options: '-c timezone=UTC' };

/** Pool par défaut — mono-IMF (comportement historique, inchangé). En
 *  multi-IMF (ASUKA_CONTROL_URL défini), c'est aussi le pool de repli pour
 *  toute requête sans IMF résolue (ex. /health, /metrics). */
export const pool = new Pool({ connectionString, max: 10, ...POOL_OPTIONS });

export type Db = NodePgDatabase<typeof schema>;

/** Db Drizzle liée au pool partagé (hors requête HTTP : scripts, tests). */
export const db: Db = drizzle(pool, { schema });

// ⚠️ La structure N'EST PAS posée ici : app_set_current_structure est
// transaction-local (set_config(..., true)) — l'appeler hors transaction
// n'aurait AUCUN effet. Le middleware ouvre la transaction et pose le
// contexte (structure + utilisateur).

// ---------------------------------------------------------------------------
// Fabrique de pools par IMF (PLAN-P3-pools, phase 3 du plan ERP global)
// ---------------------------------------------------------------------------
// Un pool par slug, créé à la demande et mis en cache (jamais recréé pour le
// même slug). En mono-IMF (isMultiImf() === false), `getPool` renvoie
// toujours le pool par défaut — AUCUNE requête au registre, comportement
// strictement identique à avant l'introduction du multi-IMF.
const poolsBySlug = new Map<string, pg.Pool>();

export class UnknownEstablishmentError extends Error {
  constructor(slug: string) {
    super(`IMF inconnue : « ${slug} ».`);
    this.name = 'UnknownEstablishmentError';
  }
}

export class InactiveEstablishmentError extends Error {
  constructor(
    slug: string,
    public readonly status: string
  ) {
    super(`IMF « ${slug} » inactive (statut « ${status} »).`);
    this.name = 'InactiveEstablishmentError';
  }
}

/**
 * Pool de l'IMF `slug`. `slug` nul/absent, ou mode mono-IMF : renvoie le pool
 * par défaut sans aucun accès au registre. Lève `UnknownEstablishmentError`
 * ou `InactiveEstablishmentError` si le slug est fourni mais invalide —
 * l'appelant (middleware) les traduit en 401/403.
 */
export async function getPool(slug?: string | null): Promise<pg.Pool> {
  if (!slug || !isMultiImf()) return pool;
  const cached = poolsBySlug.get(slug);
  if (cached) return cached;

  const est = await resolveEstablishment(slug);
  if (!est) throw new UnknownEstablishmentError(slug);
  if (est.status !== 'actif') throw new InactiveEstablishmentError(slug, est.status);

  const created = new Pool({
    connectionString: connectionStringForDatabase(est.databaseName),
    max: 5, // plusieurs pools coexistent en multi-IMF : plafond plus bas par base
    ...POOL_OPTIONS,
  });
  poolsBySlug.set(slug, created);
  return created;
}

/** Sonde de connectivité (utilisée par /api/v1/health/db). */
export async function pingDb(): Promise<{ version: string; tables: number }> {
  const version = await pool.query<{ v: string }>("SELECT current_setting('server_version') AS v");
  const tables = await pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
  );
  return {
    version: version.rows[0].v,
    tables: tables.rows[0].n,
  };
}
