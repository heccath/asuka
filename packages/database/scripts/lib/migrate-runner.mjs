// Logique d'application d'un dossier de migrations SQL à UNE base, extraite
// de migrate.mjs (phase 2 du plan ERP global, PLAN-P1-runner) pour être
// réutilisable : une base seule (comportement historique, inchangé) ou une
// liste de bases (multi-IMF, ADR-008).
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import pg from 'pg';

/**
 * Applique les fichiers `*.sql` manquants d'un dossier à une base, dans
 * l'ordre alphabétique, chacun dans sa propre transaction (BEGIN/COMMIT,
 * ROLLBACK si une migration échoue — comportement inchangé depuis SP0-T3).
 *
 * @param {object} opts
 * @param {string} opts.connectionString
 * @param {string} opts.migrationsDir
 * @param {boolean} [opts.reset] Détruit le schéma public avant de migrer (dev uniquement).
 * @returns {Promise<{ applied: string[] }>}
 */
export async function applyMigrations({ connectionString, migrationsDir, reset = false }) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied = [];
  try {
    if (reset) {
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    }
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       VARCHAR(255) PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationsDir)).filter(f => f.endsWith('.sql')).sort();
    const alreadyApplied = new Set(
      (await client.query('SELECT name FROM schema_migrations')).rows.map(r => r.name)
    );

    for (const file of files) {
      if (alreadyApplied.has(file)) continue;
      const sql = await readFile(path.join(migrationsDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw new Error(`Échec de ${file} : ${err.message}`);
      }
      applied.push(file);
    }
    return { applied };
  } finally {
    await client.end();
  }
}

/**
 * Dernière migration appliquée à une base (ordre alphabétique), ou null si
 * aucune. Utilisé pour comparer une base à `asuka_template` avant d'en créer
 * une copie (PLAN-P2-create : refuse si le modèle est en retard).
 */
export async function latestAppliedMigration(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const exists = await client.query(
      `SELECT to_regclass('public.schema_migrations') IS NOT NULL AS ok`
    );
    if (!exists.rows[0].ok) return null;
    const row = await client.query(
      'SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1'
    );
    return row.rows[0]?.name ?? null;
  } finally {
    await client.end();
  }
}

/** Dernier fichier `*.sql` d'un dossier de migrations, par ordre alphabétique. */
export async function latestMigrationFile(migrationsDir) {
  const files = (await readdir(migrationsDir)).filter(f => f.endsWith('.sql')).sort();
  return files.at(-1) ?? null;
}
