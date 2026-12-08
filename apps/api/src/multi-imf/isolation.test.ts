// Isolation entre IMF (PLAN-P3-isolation-tests, ADR-008-rls, phase 3).
//
// ⚠️ Ce fichier ne doit JAMAIS tourner dans la même suite que le reste de
// l'API : ASUKA_CONTROL_URL/ASUKA_BASE_URL doivent être posées AVANT le
// chargement du module `db/establishments.ts` (constante lue une seule fois
// à l'import), donc avant que vitest charge le moindre autre fichier qui en
// dépend. Invocation dédiée :
//
//   ASUKA_TEST_ADMIN_URL=postgres://postgres:***@host:port/postgres \
//     node scripts/run-multi-imf-isolation-test.mjs
//
// (le script crée les deux bases d'IMF + le registre, pose
// ASUKA_CONTROL_URL/ASUKA_BASE_URL, puis invoque vitest sur CE fichier seul).
// Sans ASUKA_CONTROL_URL déjà posée en entrant ici, la suite se passe
// silencieusement (comme les autres suites DB du dépôt).
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { login } from '../auth/service.js';
import { establishmentContext } from '../db/establishment-context.js';
import { isMultiImf } from '../db/establishments.js';

let reachable = isMultiImf();

const SLUG_A = process.env.ASUKA_TEST_SLUG_A ?? 'imf-iso-a';
const SLUG_B = process.env.ASUKA_TEST_SLUG_B ?? 'imf-iso-b';
const DB_A = process.env.ASUKA_TEST_DB_A ?? '';
const DB_B = process.env.ASUKA_TEST_DB_B ?? '';

// Même identifiant de connexion dans les deux IMF — c'est exactement le
// scénario que l'isolation doit couvrir : deux comptes sans aucun rapport,
// qui partagent un email, dans deux bases distinctes.
const SHARED_EMAIL = 'commun@isolation.test';
const PASSWORD = 'Isolation-2026!';

function connectionStringFor(databaseName: string): string {
  const base = new URL(process.env.ASUKA_BASE_URL!);
  base.pathname = '/' + databaseName;
  return base.toString();
}

async function seedUser(databaseName: string, structureName: string): Promise<void> {
  const url = connectionStringFor(databaseName);
  const admin = new Client({ connectionString: url });
  await admin.connect();
  try {
    const structure = await admin.query<{ id: string }>(
      `INSERT INTO structures (type, name) VALUES ('siege', $1) RETURNING id`,
      [structureName]
    );
    const role = await admin.query<{ id: string }>(
      `SELECT id FROM roles WHERE code = 'super_admin'`
    );
    const { hashPassword } = await import('../auth/password.js');
    const passwordHash = await hashPassword(PASSWORD);
    const user = await admin.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, structure_id, level, status)
       VALUES ($1, $2, $3, 'operateur', 'actif') RETURNING id`,
      [SHARED_EMAIL, passwordHash, structure.rows[0].id]
    );
    await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
      user.rows[0].id,
      role.rows[0].id,
    ]);
  } finally {
    await admin.end();
  }
}

beforeAll(async () => {
  if (!reachable) return;
  if (!DB_A || !DB_B) {
    reachable = false;
    return;
  }
  try {
    await seedUser(DB_A, 'Siège IMF A');
    await seedUser(DB_B, 'Siège IMF B');
  } catch {
    reachable = false;
  }
}, 30_000);

afterAll(async () => {
  // Rien à nettoyer ici : le script appelant (jetable) détruit les bases.
});

describe('isolation multi-IMF (login)', () => {
  it('le multi-IMF est activé pour cette suite', () => {
    expect(reachable).toBe(true);
  });

  it.skipIf(!reachable)(
    'le même identifiant se connecte à des comptes différents selon l’IMF',
    async () => {
      const [resultA, resultB] = await Promise.all([
        establishmentContext.run(
          { pool: await (await import('../db/client.js')).getPool(SLUG_A), slug: SLUG_A },
          () => login(SHARED_EMAIL, PASSWORD, null, null)
        ),
        establishmentContext.run(
          { pool: await (await import('../db/client.js')).getPool(SLUG_B), slug: SLUG_B },
          () => login(SHARED_EMAIL, PASSWORD, null, null)
        ),
      ]);
      expect('token' in resultA).toBe(true);
      expect('token' in resultB).toBe(true);
      if ('token' in resultA && 'token' in resultB) {
        expect(resultA.user.id).not.toBe(resultB.user.id); // comptes distincts
        expect(resultA.token).not.toBe(resultB.token); // jetons distincts
      }
    }
  );

  it.skipIf(!reachable)('un slug inconnu est refusé', async () => {
    const { getPool, UnknownEstablishmentError } = await import('../db/client.js');
    await expect(getPool('imf-totalement-inconnue')).rejects.toBeInstanceOf(
      UnknownEstablishmentError
    );
  });
});
