#!/usr/bin/env node
// Orchestration du test d'isolation multi-IMF (PLAN-P3-isolation-tests,
// phase 3 du plan ERP global) : crée deux bases d'IMF jetables + un registre
// jetable, les migre et les seede, pose les variables d'environnement
// multi-IMF, lance vitest sur le seul fichier qui en a besoin
// (src/multi-imf/isolation.test.ts — il DOIT tourner seul, voir son en-tête),
// puis détruit les trois bases quel que soit le résultat.
//
// Usage :
//   ASUKA_TEST_ADMIN_URL=postgres://postgres:***@host:port/postgres \
//     node scripts/run-multi-imf-isolation-test.mjs
import { execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import pg from 'pg';

const execFileAsync = promisify(execFile);

function spawnInherit(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', code => {
      if (code === 0) resolve();
      else reject(new Error(`${command} a quitté avec le code ${code}`));
    });
  });
}
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..', '..', '..');
const DB_MIGRATIONS = path.join(REPO_ROOT, 'packages', 'database', 'migrations');
const DB_CONTROL_MIGRATIONS = path.join(REPO_ROOT, 'packages', 'database', 'control');
const DB_SEED_SCRIPT = path.join(REPO_ROOT, 'packages', 'database', 'scripts', 'seed.mjs');

const ADMIN_MAINT_URL = process.env.ASUKA_TEST_ADMIN_URL;
if (!ADMIN_MAINT_URL) {
  console.log('ASUKA_TEST_ADMIN_URL absent — test d’isolation multi-IMF ignoré.');
  process.exit(0);
}

const DB_A = 'asuka_isoa_test';
const DB_B = 'asuka_isob_test';
const DB_CONTROL = 'asuka_isoctrl_test';
const SLUG_A = 'imf-iso-a';
const SLUG_B = 'imf-iso-b';

function baseUrlFrom(adminMaintUrl) {
  const u = new URL(adminMaintUrl);
  u.pathname = '';
  return u.toString().replace(/\/$/, '');
}

async function withMaintClient(fn) {
  const client = new pg.Client({ connectionString: ADMIN_MAINT_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function main() {
  const base = baseUrlFrom(ADMIN_MAINT_URL);
  const urlFor = db => `${base}/${db}`;

  console.log('[1/5] Création des bases jetables…');
  await withMaintClient(async client => {
    for (const db of [DB_A, DB_B, DB_CONTROL]) {
      await client.query(`DROP DATABASE IF EXISTS ${db}`);
      await client.query(`CREATE DATABASE ${db}`);
    }
  });

  try {
    console.log('[2/5] Migrations + seeds des deux IMF…');
    const { applyMigrations } = await import(
      pathToFileURL(
        path.join(REPO_ROOT, 'packages', 'database', 'scripts', 'lib', 'migrate-runner.mjs')
      ).href
    );
    for (const db of [DB_A, DB_B]) {
      await applyMigrations({ connectionString: urlFor(db), migrationsDir: DB_MIGRATIONS });
      await execFileAsync('node', [DB_SEED_SCRIPT], {
        env: { ...process.env, DATABASE_URL: urlFor(db) },
      });
    }

    console.log('[3/5] Registre de contrôle…');
    await applyMigrations({
      connectionString: urlFor(DB_CONTROL),
      migrationsDir: DB_CONTROL_MIGRATIONS,
    });
    await withMaintClient(() => undefined); // no-op (garde la forme symétrique)
    const control = new pg.Client({ connectionString: urlFor(DB_CONTROL) });
    await control.connect();
    await control.query(
      `INSERT INTO establishments (slug, database_name, display_name, status) VALUES
       ($1, $2, 'IMF Isolation A', 'actif'), ($3, $4, 'IMF Isolation B', 'actif')`,
      [SLUG_A, DB_A, SLUG_B, DB_B]
    );
    await control.end();

    console.log('[4/5] Exécution du test d’isolation…');
    await spawnInherit(
      'node',
      [
        path.join(REPO_ROOT, 'node_modules', 'vitest', 'vitest.mjs'),
        'run',
        '--config',
        'vitest.multi-imf.config.ts',
      ],
      {
        cwd: path.join(REPO_ROOT, 'apps', 'api'),
        env: {
          ...process.env,
          ASUKA_CONTROL_URL: urlFor(DB_CONTROL),
          ASUKA_BASE_URL: base,
          ASUKA_TEST_SLUG_A: SLUG_A,
          ASUKA_TEST_SLUG_B: SLUG_B,
          ASUKA_TEST_DB_A: DB_A,
          ASUKA_TEST_DB_B: DB_B,
        },
      }
    );
    console.log('[5/5] ✅ Test d’isolation multi-IMF réussi.');
  } finally {
    console.log('Nettoyage des bases jetables…');
    await withMaintClient(async client => {
      for (const db of [DB_A, DB_B, DB_CONTROL]) {
        await client
          .query(
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [db]
          )
          .catch(() => undefined);
        await client.query(`DROP DATABASE IF EXISTS ${db}`).catch(() => undefined);
      }
    });
  }
}

main().catch(err => {
  console.error('✗', err.message);
  process.exitCode = 1;
});
