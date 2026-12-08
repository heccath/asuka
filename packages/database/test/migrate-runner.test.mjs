// Tests du runner multi-cibles (PLAN-P1-tests-runner, phase 2 du plan ERP
// global). Les 6 cas listés dans docs/plan-multi-imf.md §Phase 1 :
//   1. migration appliquée sur deux bases ;
//   2. échec sur une base, l'autre reste correcte (isolation) ;
//   3. verrou déjà pris → base ignorée, pas migrée ;
//   4. slug inconnu refusé ;
//   5. --reset refusé en mode multi-IMF ;
//   6. mode base seule produit le même résultat qu'avant (non-régression).
//
// Garde : ces tests créent et détruisent des bases PostgreSQL jetables sur le
// SERVEUR désigné par ASUKA_TEST_ADMIN_URL (connexion admin vers la base de
// maintenance « postgres », pas une base applicative). Sans cette variable,
// la suite se passe silencieusement (comme apps/api/src/db/*.test.ts).
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { applyMigrations } from '../scripts/lib/migrate-runner.mjs';
import { getEstablishment, withEstablishmentLock } from '../scripts/lib/targets.mjs';

const execFileAsync = promisify(execFile);

const ADMIN_MAINT_URL = process.env.ASUKA_TEST_ADMIN_URL; // .../postgres
let reachable = Boolean(ADMIN_MAINT_URL);

let BASE_URL = '';
let CONTROL_URL = '';
let migrationsDir = '';
const DB_A = 'asuka_mrtest_a';
const DB_B = 'asuka_mrtest_b';
const DB_CONTROL = 'asuka_mrtest_control';

async function maintClient(fn) {
  const client = new pg.Client({ connectionString: ADMIN_MAINT_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  if (!reachable) return;
  try {
    await maintClient(async client => {
      for (const db of [DB_A, DB_B, DB_CONTROL]) {
        await client.query(`DROP DATABASE IF EXISTS ${db}`);
        await client.query(`CREATE DATABASE ${db}`);
      }
    });
  } catch {
    reachable = false;
    return;
  }

  const base = new URL(ADMIN_MAINT_URL);
  base.pathname = '';
  BASE_URL = base.toString().replace(/\/$/, '');
  CONTROL_URL = `${BASE_URL}/${DB_CONTROL}`;

  // Schéma de contrôle minimal (pas besoin de control-migrate.mjs : on ne
  // teste pas ce script ici, seulement le runner de migrations).
  await maintClient(() => undefined); // no-op, garde la forme symétrique
  const controlClient = new pg.Client({ connectionString: CONTROL_URL });
  await controlClient.connect();
  await controlClient.query(`
    CREATE TABLE establishments (
      slug text PRIMARY KEY,
      database_name text NOT NULL,
      display_name text NOT NULL,
      status text NOT NULL DEFAULT 'actif',
      schema_version text
    );
    CREATE TABLE migration_runs (
      id bigserial PRIMARY KEY,
      slug text NOT NULL,
      migration text NOT NULL,
      result text NOT NULL,
      error text,
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz
    );
  `);
  await controlClient.query(
    `INSERT INTO establishments (slug, database_name, display_name) VALUES
     ('imf-a', $1, 'IMF A'), ('imf-b', $2, 'IMF B')`,
    [DB_A, DB_B]
  );
  await controlClient.end();

  // Dossier de migrations jetable : deux fichiers simples, suffisants pour
  // vérifier l'application réelle sans dépendre du schéma complet du produit.
  migrationsDir = await mkdtemp(join(tmpdir(), 'asuka-migrate-test-'));
  await writeFile(
    join(migrationsDir, '0001_table_a.sql'),
    'CREATE TABLE marker_a (id serial PRIMARY KEY);'
  );
  await writeFile(
    join(migrationsDir, '0002_table_b.sql'),
    'CREATE TABLE marker_b (id serial PRIMARY KEY);'
  );
}, 30_000);

afterAll(async () => {
  if (!reachable) return;
  if (migrationsDir) await rm(migrationsDir, { recursive: true, force: true });
  await maintClient(async client => {
    for (const db of [DB_A, DB_B, DB_CONTROL]) {
      await client.query(`DROP DATABASE IF EXISTS ${db}`);
    }
  });
});

const MIGRATE_SCRIPT = new URL('../scripts/migrate.mjs', import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  '$1'
); // chemin Windows correct (file URL → chemin natif)

function runMigrateCli(args, env) {
  return execFileAsync('node', [MIGRATE_SCRIPT, ...args], {
    env: { ...process.env, ...env },
  });
}

describe('runner multi-cibles (migrate.mjs)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it.skipIf(!reachable)('1. migration appliquée sur deux bases', async () => {
    const urlA = `${BASE_URL}/${DB_A}`;
    const urlB = `${BASE_URL}/${DB_B}`;
    const resA = await applyMigrations({ connectionString: urlA, migrationsDir });
    const resB = await applyMigrations({ connectionString: urlB, migrationsDir });
    expect(resA.applied).toEqual(['0001_table_a.sql', '0002_table_b.sql']);
    expect(resB.applied).toEqual(['0001_table_a.sql', '0002_table_b.sql']);

    for (const url of [urlA, urlB]) {
      const client = new pg.Client({ connectionString: url });
      await client.connect();
      const r = await client.query(
        "SELECT to_regclass('public.marker_a') IS NOT NULL AS a, to_regclass('public.marker_b') IS NOT NULL AS b"
      );
      expect(r.rows[0]).toEqual({ a: true, b: true });
      await client.end();
    }

    // Rejouer est un no-op (idempotent) : aucune nouvelle migration appliquée.
    const replay = await applyMigrations({ connectionString: urlA, migrationsDir });
    expect(replay.applied).toEqual([]);
  });

  it.skipIf(!reachable)(
    '2. échec sur une base inexistante, les autres bases restent correctes (CLI --continue-on-error)',
    async () => {
      const { stdout, stderr } = await runMigrateCli(['--all', '--continue-on-error'], {
        ASUKA_CONTROL_URL: CONTROL_URL,
        ASUKA_BASE_URL: BASE_URL,
      }).catch(e => ({ stdout: e.stdout, stderr: e.stderr, failed: true }));
      expect(stdout + stderr).toMatch(/imf-a.*à jour|imf-b.*à jour/s);

      // Ajoute une 3ᵉ IMF pointant vers une base absente : elle doit échouer
      // sans empêcher les deux premières de rester migrées.
      const controlClient = new pg.Client({ connectionString: CONTROL_URL });
      await controlClient.connect();
      await controlClient.query(
        `INSERT INTO establishments (slug, database_name, display_name) VALUES ('imf-manquante', 'asuka_base_absente', 'IMF Manquante')`
      );
      await controlClient.end();

      let caught = null;
      try {
        await runMigrateCli(['--all', '--continue-on-error'], {
          ASUKA_CONTROL_URL: CONTROL_URL,
          ASUKA_BASE_URL: BASE_URL,
        });
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeTruthy(); // exit code != 0 : au moins une IMF a échoué
      expect(caught.stderr + caught.stdout).toMatch(/asuka_base_absente|does not exist/);

      // Les deux bases saines restent accessibles et intactes.
      for (const db of [DB_A, DB_B]) {
        const client = new pg.Client({ connectionString: `${BASE_URL}/${db}` });
        await client.connect();
        const r = await client.query("SELECT to_regclass('public.marker_a') IS NOT NULL AS ok");
        expect(r.rows[0].ok).toBe(true);
        await client.end();
      }
    }
  );

  it.skipIf(!reachable)('3. verrou déjà pris → base ignorée, pas migrée', async () => {
    const urlA = `${BASE_URL}/${DB_A}`;
    const holder = new pg.Client({ connectionString: urlA });
    await holder.connect();
    const key = lockKeyFor('imf-a');
    await holder.query('SELECT pg_advisory_lock($1)', [key]);
    try {
      const result = await withEstablishmentLock(urlA, 'imf-a', async () => 'ne-doit-pas-arriver');
      expect(result).toEqual({ locked: false });
    } finally {
      await holder.query('SELECT pg_advisory_unlock($1)', [key]);
      await holder.end();
    }

    // Une fois libéré, le verrou est accordé.
    const after = await withEstablishmentLock(urlA, 'imf-a', async () => 'ok');
    expect(after).toEqual({ locked: true, result: 'ok' });
  });

  it.skipIf(!reachable)('4. slug inconnu refusé', async () => {
    await expect(
      runMigrateCli(['--establishment', 'imf-inconnue'], {
        ASUKA_CONTROL_URL: CONTROL_URL,
        ASUKA_BASE_URL: BASE_URL,
      })
    ).rejects.toMatchObject({ code: 1 });

    const est = await getEstablishment(CONTROL_URL, 'imf-inconnue');
    expect(est).toBeNull();
  });

  it.skipIf(!reachable)('5. --reset refusé en mode multi-IMF', async () => {
    await expect(
      runMigrateCli(['--establishment', 'imf-a', '--reset'], {
        ASUKA_CONTROL_URL: CONTROL_URL,
        ASUKA_BASE_URL: BASE_URL,
      })
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('refusé') });
  });

  it.skipIf(!reachable)(
    '6. mode base seule (DATABASE_URL) : même résultat qu’avant, sans registre',
    async () => {
      const urlA = `${BASE_URL}/${DB_A}`;
      const { stdout } = await runMigrateCli([], { DATABASE_URL: urlA });
      expect(stdout).toMatch(/à jour \(0 migration\)/); // déjà migrée par le test 1
    }
  );
});

function lockKeyFor(slug) {
  const s = `asuka-migrate:${slug}`;
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}
