// Tests de la création scriptée d'une IMF (PLAN-P2-create, phase 2 du plan
// ERP global) : copie du modèle, seeds, invariants, registre, suppression.
//
// Garde : comme migrate-runner.test.mjs, se passe silencieusement sans
// ASUKA_TEST_ADMIN_URL (connexion admin vers la base de maintenance
// « postgres » du serveur de test).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkOperatorInvariants } from '../scripts/lib/invariants.mjs';
import { connectionStringFor, getEstablishment } from '../scripts/lib/targets.mjs';

const execFileAsync = promisify(execFile);

const ADMIN_MAINT_URL = process.env.ASUKA_TEST_ADMIN_URL;
let reachable = Boolean(ADMIN_MAINT_URL);

let BASE_URL = '';
let CONTROL_URL = '';
const TEMPLATE_DB = 'asuka_cetest_template';
const CONTROL_DB = 'asuka_cetest_control';
const SLUG = 'imf-cetest';
let createdDatabaseName = '';

async function maintClient(fn) {
  const client = new pg.Client({ connectionString: ADMIN_MAINT_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function scriptPath(name) {
  return new URL(`../scripts/${name}`, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
}

function run(script, args, env) {
  return execFileAsync('node', [scriptPath(script), ...args], {
    env: { ...process.env, ...env },
  });
}

beforeAll(async () => {
  if (!reachable) return;
  try {
    await maintClient(async client => {
      for (const db of [TEMPLATE_DB, CONTROL_DB]) {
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
  CONTROL_URL = `${BASE_URL}/${CONTROL_DB}`;

  // Modèle : on réutilise template.mjs mais pointé sur notre base jetable
  // (il cible toujours « asuka_template » par construction — on la crée
  // nous-mêmes sous ce nom, dédiée à ce test, pour ne jamais toucher un vrai
  // modèle partagé).
  await maintClient(async client => {
    await client.query('DROP DATABASE IF EXISTS asuka_template');
  });
  // Renomme notre base jetable en « asuka_template » : c'est le nom que
  // template.mjs et create-establishment.mjs ciblent en dur (TEMPLATE_DATABASE).
  await maintClient(client => client.query(`ALTER DATABASE ${TEMPLATE_DB} RENAME TO asuka_template`));

  await run('template.mjs', [], { ASUKA_BASE_URL: BASE_URL });
  await run('control-migrate.mjs', [], { ASUKA_CONTROL_URL: CONTROL_URL });
}, 120_000);

afterAll(async () => {
  if (!reachable) return;
  await maintClient(async client => {
    const dbs = ['asuka_template', CONTROL_DB];
    if (createdDatabaseName) dbs.push(createdDatabaseName);
    for (const db of dbs) {
      await client
        .query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [db]
        )
        .catch(() => undefined);
      await client.query(`DROP DATABASE IF EXISTS ${db}`).catch(() => undefined);
    }
  });
}, 30_000);

describe('création d’une IMF (create-establishment.mjs)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it.skipIf(!reachable)('crée une IMF : copie du modèle, seeds, invariants, registre', async () => {
    const { stdout } = await run(
      'create-establishment.mjs',
      ['--slug', SLUG, '--name', 'IMF Test Création'],
      { ASUKA_CONTROL_URL: CONTROL_URL, ASUKA_BASE_URL: BASE_URL }
    );
    expect(stdout).toMatch(/créée, statut essai/);

    const est = await getEstablishment(CONTROL_URL, SLUG);
    expect(est).toBeTruthy();
    expect(est.status).toBe('essai');
    createdDatabaseName = est.database_name;

    const { ok, details } = await checkOperatorInvariants(
      connectionStringFor(BASE_URL, createdDatabaseName)
    );
    expect(ok).toBe(true);
    expect(details.operators).toBe(1);
    expect(details.roles_metier).toBeGreaterThanOrEqual(6);
  });

  it.skipIf(!reachable)('refuse un slug déjà utilisé', async () => {
    await expect(
      run('create-establishment.mjs', ['--slug', SLUG, '--name', 'Doublon'], {
        ASUKA_CONTROL_URL: CONTROL_URL,
        ASUKA_BASE_URL: BASE_URL,
      })
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('déjà utilisé') });
  });

  it.skipIf(!reachable)('refuse de supprimer sans RESET_CONFIRM', async () => {
    await expect(
      run('drop-establishment.mjs', ['--slug', SLUG], {
        ASUKA_CONTROL_URL: CONTROL_URL,
        ASUKA_BASE_URL: BASE_URL,
      })
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('RESET_CONFIRM') });
  });

  it.skipIf(!reachable)('refuse de supprimer une IMF active', async () => {
    const control = new pg.Client({ connectionString: CONTROL_URL });
    await control.connect();
    await control.query("UPDATE establishments SET status = 'actif' WHERE slug = $1", [SLUG]);
    await control.end();

    await expect(
      run('drop-establishment.mjs', ['--slug', SLUG], {
        ASUKA_CONTROL_URL: CONTROL_URL,
        ASUKA_BASE_URL: BASE_URL,
        RESET_CONFIRM: SLUG,
      })
    ).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining('active') });

    const control2 = new pg.Client({ connectionString: CONTROL_URL });
    await control2.connect();
    await control2.query("UPDATE establishments SET status = 'essai' WHERE slug = $1", [SLUG]);
    await control2.end();
  });

  it.skipIf(!reachable)('supprime l’IMF avec la confirmation explicite', async () => {
    const { stdout } = await run('drop-establishment.mjs', ['--slug', SLUG], {
      ASUKA_CONTROL_URL: CONTROL_URL,
      ASUKA_BASE_URL: BASE_URL,
      RESET_CONFIRM: SLUG,
    });
    expect(stdout).toMatch(/supprimée/);

    const est = await getEstablishment(CONTROL_URL, SLUG);
    expect(est).toBeNull();
    createdDatabaseName = ''; // déjà supprimée, l'afterAll n'a rien à refaire
  });
});
