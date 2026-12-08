#!/usr/bin/env node
// Runner de migrations SQL (SP0-T3, ADR-001). Multi-cibles depuis ADR-008 /
// PLAN-P1-runner (phase 2 du plan ERP global) : une base seule (comportement
// historique, inchangé) ou une liste de bases d'IMF via le registre
// « asuka_control ».
//
// Base seule (comportement historique) :
//   DATABASE_URL=postgres://... node scripts/migrate.mjs [--reset]
//
// Multi-IMF :
//   ASUKA_CONTROL_URL=postgres://.../asuka_control \
//   ASUKA_BASE_URL=postgres://user:pass@host:port \
//     node scripts/migrate.mjs --establishment imf-1 [--establishment imf-2]
//     node scripts/migrate.mjs --all [--continue-on-error]
//
// `--reset` est refusé en mode multi-IMF : trop destructeur pour cibler
// plusieurs bases à la fois sans confirmation individuelle.
import { assertResetConfirmed, requireExplicitDatabase } from '../../../scripts/assert-test-database.mjs';

import { applyMigrations } from './lib/migrate-runner.mjs';
import {
  connectionStringFor,
  getEstablishment,
  listEstablishments,
  recordMigrationRun,
  updateSchemaVersion,
  withEstablishmentLock,
} from './lib/targets.mjs';

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

const args = process.argv.slice(2);
const reset = args.includes('--reset');
const all = args.includes('--all');
const continueOnError = args.includes('--continue-on-error');
const establishmentSlugs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--establishment') establishmentSlugs.push(args[i + 1]);
}

async function migrateOne(connectionString, label) {
  if (reset) {
    const target = assertResetConfirmed({ url: connectionString, name: 'DATABASE_URL' });
    console.log(`⚠️  Reset du schéma public de « ${target} » (${label})…`);
  }
  const { applied } = await applyMigrations({
    connectionString,
    migrationsDir: MIGRATIONS_DIR,
    reset,
  });
  for (const file of applied) console.log(`→ [${label}] ${file}`);
  return applied;
}

async function runSingle() {
  const DATABASE_URL = requireExplicitDatabase({
    url: process.env.DATABASE_URL,
    name: 'DATABASE_URL',
  });
  const applied = await migrateOne(DATABASE_URL, 'base unique');
  console.log(
    applied.length ? `✅ ${applied.length} migration(s) appliquée(s)` : '✅ Base à jour (0 migration)'
  );
}

async function runMulti() {
  if (reset) {
    throw new Error(
      '--reset est refusé en mode multi-IMF (--establishment/--all) : trop destructeur pour cibler plusieurs bases à la fois.'
    );
  }
  const CONTROL_URL = requireExplicitDatabase({
    url: process.env.ASUKA_CONTROL_URL,
    name: 'ASUKA_CONTROL_URL',
  });
  const BASE_URL = requireExplicitDatabase({
    url: process.env.ASUKA_BASE_URL,
    name: 'ASUKA_BASE_URL',
  });

  let targets;
  if (all) {
    targets = await listEstablishments(CONTROL_URL, { status: 'actif' });
  } else {
    targets = [];
    for (const slug of establishmentSlugs) {
      const est = await getEstablishment(CONTROL_URL, slug);
      if (!est) throw new Error(`IMF inconnue dans le registre : « ${slug} »`);
      targets.push(est);
    }
  }

  if (targets.length === 0) {
    console.log('Aucune IMF ciblée (registre vide, ou status actif absent, ou slug introuvable).');
    return;
  }

  let failures = 0;
  for (const est of targets) {
    const connectionString = connectionStringFor(BASE_URL, est.database_name);
    const { locked, result } = await withEstablishmentLock(connectionString, est.slug, async () => {
      try {
        const applied = await migrateOne(connectionString, est.slug);
        for (const file of applied) {
          await recordMigrationRun(CONTROL_URL, { slug: est.slug, migration: file, result: 'ok' });
        }
        if (applied.length) {
          await updateSchemaVersion(CONTROL_URL, est.slug, applied.at(-1));
        }
        return { ok: true };
      } catch (err) {
        await recordMigrationRun(CONTROL_URL, {
          slug: est.slug,
          migration: '(échec — voir message)',
          result: 'ko',
          error: err.message,
        });
        return { ok: false, error: err.message };
      }
    });
    if (!locked) {
      console.log(`⏭️  ${est.slug} : déjà en cours de migration ailleurs, ignorée.`);
      continue;
    }
    if (!result.ok) {
      failures++;
      console.error(`✗ ${est.slug} : ${result.error}`);
      if (!continueOnError) break;
    } else {
      console.log(`✅ ${est.slug} à jour`);
    }
  }

  if (failures > 0) {
    throw new Error(`${failures} IMF en échec.`);
  }
  console.log('✅ Toutes les IMF ciblées sont à jour.');
}

const run = all || establishmentSlugs.length > 0 ? runMulti : runSingle;

run().catch(err => {
  console.error('✗', err.message);
  process.exit(1);
});
