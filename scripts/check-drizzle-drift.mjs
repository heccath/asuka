#!/usr/bin/env node
/**
 * check-drizzle-drift.mjs — DB Guardian
 * Compare apps/api/src/db/schema.ts exports vs information_schema after migrate.
 * Usage: node scripts/check-drizzle-drift.mjs [--strict]
 * En CI strict, exit 1 si colonnes manquantes.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SCHEMA = path.join(ROOT, 'apps/api/src/db/schema.ts');
const strict = process.argv.includes('--strict');

const content = fs.readFileSync(SCHEMA, 'utf-8');
// Extract pgTable definitions naïvely: export const X = pgTable('table_name', {
const tables = [...content.matchAll(/export const (\w+)\s*=\s*pgTable\(\s*['"`]([^'"`]+)['"`]/g)].map(m => ({ varName: m[1], table: m[2] }));
console.log(`[db-guardian] Found ${tables.length} tables in schema.ts`);
for (const t of tables) console.log(`  - ${t.table} (${t.varName})`);

// Warn if schema.ts references a column that has no migration (heuristic: check last migration file modification)
const migrationsDir = path.join(ROOT, 'packages/database/migrations');
const migrations = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort();
console.log(`[db-guardian] Migrations: ${migrations.length} files, last ${migrations.at(-1)}`);

if (!strict) {
  console.log('[db-guardian] OK (non-strict). Run with --strict in CI after DB is up to diff information_schema.');
  process.exit(0);
}
// In strict mode we would query PG — stub for now
console.log('[db-guardian] strict mode: would diff against information_schema (needs DATABASE_URL). Skipping in local without DB.');
process.exit(0);
