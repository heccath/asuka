#!/usr/bin/env node
// Runner de migrations SQL (SP0-T3) — ADR-001
// Usage : DATABASE_URL=postgres://... node scripts/migrate.mjs [--reset]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
const DATABASE_URL =
  process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/asuka';

const client = new pg.Client({ connectionString: DATABASE_URL });

async function run() {
  await client.connect();
  try {
    if (process.argv.includes('--reset')) {
      console.log('⚠️  Reset du schéma public (dev)…');
      await client.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    }
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name       VARCHAR(255) PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(MIGRATIONS_DIR))
      .filter((f) => f.endsWith('.sql'))
      .sort();
    const applied = new Set(
      (await client.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name)
    );

    let count = 0;
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      console.log(`→ ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Échec de ${file} : ${err.message}`);
      }
      count++;
    }
    console.log(count ? `✅ ${count} migration(s) appliquée(s)` : '✅ Base à jour (0 migration)');
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('✗', err.message);
  process.exit(1);
});
