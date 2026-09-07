// Tests d'intégration — éditeur RBAC (P4) :
//   1. listRoles : rôles du tenant avec permissions et membres ;
//   2. createRole : création + code dupliqué refusé ;
//   3. setPermissions : remplacement du jeu de permissions ;
//   4. remove : refusé sur un rôle template ou rattaché à des utilisateurs.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';

import { createRole, listRoles, removeRole, setPermissions } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string | null = null;
let structureId: string;
let dgId: string;
let roleId: string;

async function asRequest(
  ctx: { tenantId: string; structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTRL'");
  for (const s of stale.rows) {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM users WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM roles WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM structures WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM tenants WHERE id = $1', [s.id]);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTRL', 'Tenant Rôles', 'SN', 'XOF', 'actif') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone) VALUES ($1, 'siege', 'Siège TESTRL', 'Dakar') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  const dg = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'dg-rl@test.test', $3, 'actif') RETURNING id`,
    [tenantId, structureId, await hashPassword('Asuka2026!RlDg')]
  );
  dgId = dg.rows[0].id;
  const role = await admin.query<{ id: string }>(
    `INSERT INTO roles (tenant_id, code, name, is_template) VALUES ($1, 'dg', 'Directeur général', true) RETURNING id`,
    [tenantId]
  );
  await admin.query(
    `INSERT INTO role_permissions (role_id, module, action) VALUES ($1, 'roles', 'lire'), ($1, 'roles', 'modifier')`,
    [role.rows[0].id]
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
    dgId,
    role.rows[0].id,
  ]);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    if (tenantId) {
      await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM roles WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM structures WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
    }
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('éditeur RBAC (P4)', () => {
  it.skipIf(!reachable)('liste les rôles avec permissions et membres', async () => {
    let roles!: Awaited<ReturnType<typeof listRoles>>;
    await asRequest({ tenantId: tenantId!, structureId, userId: dgId }, async () => {
      roles = await listRoles();
    });
    expect(roles.length).toBe(1);
    expect(roles[0].code).toBe('dg');
    expect(roles[0].members).toBe(1);
    expect(roles[0].permissions.length).toBeGreaterThan(0);
  });

  it.skipIf(!reachable)('crée un rôle (code dupliqué refusé)', async () => {
    let created!: Awaited<ReturnType<typeof createRole>>;
    await asRequest({ tenantId: tenantId!, structureId, userId: dgId }, async () => {
      created = await createRole({ code: 'chef_agence', name: 'Chef d’agence' });
    });
    roleId = created.id;
    expect(created.code).toBe('chef_agence');
    await expect(
      asRequest({ tenantId: tenantId!, structureId, userId: dgId }, async () => {
        await createRole({ code: 'chef_agence', name: 'Doublon' });
      })
    ).rejects.toThrow(/déjà utilisé/);
  });

  it.skipIf(!reachable)('remplace le jeu de permissions', async () => {
    let updated!: number;
    await asRequest({ tenantId: tenantId!, structureId, userId: dgId }, async () => {
      updated = await setPermissions(roleId, [
        { module: 'caisse', action: 'lire' },
        { module: 'caisse', action: 'encaisser' },
      ]);
    });
    expect(updated).toBe(2);
    let roles!: Awaited<ReturnType<typeof listRoles>>;
    await asRequest({ tenantId: tenantId!, structureId, userId: dgId }, async () => {
      roles = await listRoles();
    });
    const role = roles.find(r => r.id === roleId);
    expect(role?.permissions.length).toBe(2);
  });

  it.skipIf(!reachable)('refuse de supprimer un rôle template', async () => {
    const dgRole = await admin.query<{ id: string }>(
      `SELECT id FROM roles WHERE tenant_id = $1 AND code = 'dg'`,
      [tenantId]
    );
    await expect(
      asRequest({ tenantId: tenantId!, structureId, userId: dgId }, async () => {
        await removeRole(dgRole.rows[0].id);
      })
    ).rejects.toThrow(/template/);
  });
});
