// Client PostgreSQL + Drizzle (ADR-001 : query builder typé, migrations SQL).
// Connexion : DATABASE_URL — défaut = rôle applicatif asuka_app (le RLS
// s'applique ; les migrations/seeds utilisent postgres côté packages/database).
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from './schema.js';

const { Pool } = pg;

export const connectionString =
  process.env.DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

export const pool = new Pool({
  connectionString,
  max: 10,
  // BUG-1-002 : toutes les sessions applicatives sont épinglées en UTC.
  // Sans cela, `operation_date` (default now()) est écrite à la date UTC
  // mais `CURRENT_DATE` est évaluée dans le fuseau du serveur (Europe/Paris
  // en dev) → solde théorique de clôture faux autour de minuit local.
  // Les bornes de dates SQL (aging, contentieux, KYC) suivent la même
  // référence — l'affichage local reste du ressort du front.
  options: '-c timezone=UTC',
});

export type Db = NodePgDatabase<typeof schema>;

/** Db Drizzle liée au pool partagé (hors requête HTTP : scripts, tests). */
export const db: Db = drizzle(pool, { schema });

// ⚠️ Le tenant N'EST PAS posé ici : app_set_current_tenant est transaction-local
// (set_config(..., true)) — l'appeler hors transaction n'aurait AUCUN effet.
// Le middleware (middleware/tenant.ts) ouvre la transaction + pose le tenant.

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
