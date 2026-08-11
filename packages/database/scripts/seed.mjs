#!/usr/bin/env node
// Runner de seeds (SP0-T3/SP0-T10) — idempotent (ON CONFLICT DO NOTHING)
// Usage : DATABASE_URL=postgres://... node scripts/seed.mjs
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEEDS_DIR = path.join(__dirname, '..', 'seeds');
const DATABASE_URL =
  process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/asuka';

const client = new pg.Client({ connectionString: DATABASE_URL });

async function run() {
  await client.connect();
  try {
    const files = (await readdir(SEEDS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = await readFile(path.join(SEEDS_DIR, file), 'utf8');
      console.log(`→ ${file}`);
      await client.query(sql);
    }
    console.log(`✅ ${files.length} seed(s) appliqué(s)`);
  } finally {
    await client.end();
  }
}

run().catch((err) => {
  console.error('✗', err.message);
  process.exit(1);
});
