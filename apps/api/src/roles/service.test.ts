// Tests d'intégration — éditeur RBAC (P4) :
//   1. listRoles : rôles de l'opérateur avec permissions et membres ;
//   2. createRole : création + code dupliqué refusé ;
//   3. setPermissions : remplacement du jeu de permissions ;
//   4. remove : refusé sur un rôle template.
//
// ⚠️ Opérateur UNIQUE (ADR-007) : plus de tenant par rôle. `roles.code` est
// désormais UNIQUE (migration 0056) et les rôles racine + leur matrice de
// permissions viennent du seed 0007 — voir operator-fixtures.ts pour le reset.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  purgeTestRoles,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { createRole, listRoles, removeRole, setPermissions } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let dgId: string;
let roleId: string;

/** Contexte applicatif : transaction + structure + utilisateur (plus de tenant). */
async function asRequest(
  ctx: { structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  try {
    await requestContext.run(client, fn);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  // Purge des données métier (audit_log est en écriture seule — 0006).
  // Les rôles racine et leur matrice (seed 0007) sont conservés par le reset ;
  // `createTestRole` recrée les rôles de ce fichier proprement.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  // `chef_agence` est créé par le test via le SERVICE `createRole`, donc il
  // échappe à `createTestRole` : purge explicite sinon le run suivant échoue
  // sur `roles.code` UNIQUE (migration 0056).
  await purgeTestRoles(admin, ['chef_agence']);

  structureId = await createStructureRow(admin, 'Siège Rôles', 'siege', undefined, 'Dakar');
  dgId = await createUser(
    admin,
    'dg-rl@test.test',
    await hashPassword('Asuka2026!RlDg'),
    structureId
  );
  const roleId_ = await createTestRole(admin, 'dg_roles', 'Directeur général', {
    isTemplate: true,
    permissions: [
      { module: 'roles', action: 'lire' },
      { module: 'roles', action: 'modifier' },
    ],
  });
  await assignRole(admin, dgId, roleId_);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('éditeur RBAC (P4)', () => {
  it.skipIf(!reachable)('liste les rôles avec permissions et membres', async () => {
    let roles!: Awaited<ReturnType<typeof listRoles>>;
    await asRequest({ structureId, userId: dgId }, async () => {
      roles = await listRoles();
    });
    // Le catalogue inclut les rôles racine du seed 0007 en plus du rôle de test.
    const dg = roles.find(r => r.code === 'dg_roles');
    expect(dg).toBeDefined();
    expect(dg?.members).toBe(1);
    expect(dg?.permissions.length).toBeGreaterThan(0);
  });

  it.skipIf(!reachable)('crée un rôle (code dupliqué refusé)', async () => {
    let created!: Awaited<ReturnType<typeof createRole>>;
    await asRequest({ structureId, userId: dgId }, async () => {
      created = await createRole({ code: 'chef_agence', name: 'Chef d’agence' });
    });
    roleId = created.id;
    expect(created.code).toBe('chef_agence');
    await expect(
      asRequest({ structureId, userId: dgId }, async () => {
        await createRole({ code: 'chef_agence', name: 'Doublon' });
      })
    ).rejects.toThrow(/déjà utilisé/);
  });

  it.skipIf(!reachable)('remplace le jeu de permissions', async () => {
    let updated!: number;
    await asRequest({ structureId, userId: dgId }, async () => {
      updated = await setPermissions(roleId, [
        { module: 'caisse', action: 'lire' },
        { module: 'caisse', action: 'encaisser' },
      ]);
    });
    expect(updated).toBe(2);
    let roles!: Awaited<ReturnType<typeof listRoles>>;
    await asRequest({ structureId, userId: dgId }, async () => {
      roles = await listRoles();
    });
    const role = roles.find(r => r.id === roleId);
    expect(role?.permissions.length).toBe(2);
  });

  it.skipIf(!reachable)('refuse de supprimer un rôle template', async () => {
    const dgRole = await admin.query<{ id: string }>(
      `SELECT id FROM roles WHERE code = 'dg_roles'`
    );
    await expect(
      asRequest({ structureId, userId: dgId }, async () => {
        await removeRole(dgRole.rows[0].id);
      })
    ).rejects.toThrow(/template/);
  });
});
