// Tests d'intégration — création de caisse rattachée à une agence (test
// direction, POST /api/v1/cash/registers) :
//   1. createRegister : caisse créée fermée, structure_id rattachée ;
//   2. refus hors périmètre (agence hors de l'arbre visible) ;
//   3. gate caisse.creer requis (utilisateur sans permission → 403).
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';

import { CashController } from './cash.controller.js';
import { createRegister } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let siegeId: string;
let agenceId: string;
let orphanId: string;
let dgId: string;
let plainId: string;

const controller = new CashController();

function req(userId: string): Request {
  return { auth: { sub: userId } } as unknown as Request;
}

async function asRequest(
  ctx: { tenantId: string; structureId: string; userId: string },
  fn: () => Promise<unknown>
): Promise<unknown> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
  await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  try {
    const result = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return result;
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTCA'");
  for (const s of stale.rows) {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM cash_registers WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM users WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM roles WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM structures WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM tenants WHERE id = $1', [s.id]);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTCA', 'Tenant Caisse', 'SN', 'XOF', 'actif') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège TESTCA') RETURNING id`,
    [tenantId]
  );
  siegeId = s.rows[0].id;
  const a = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, parent_id) VALUES ($1, 'agence', 'Agence TESTCA', $2) RETURNING id`,
    [tenantId, siegeId]
  );
  agenceId = a.rows[0].id;
  const o = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, parent_id) VALUES ($1, 'agence', 'Agence orpheline', NULL) RETURNING id`,
    [tenantId]
  );
  orphanId = o.rows[0].id;

  const dg = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'dg-ca@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, siegeId]
  );
  dgId = dg.rows[0].id;
  const plain = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'plain-ca@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, siegeId]
  );
  plainId = plain.rows[0].id;

  const role = await admin.query<{ id: string }>(
    `INSERT INTO roles (tenant_id, code, name) VALUES ($1, 'dg', 'DG') RETURNING id`,
    [tenantId]
  );
  await admin.query(
    `INSERT INTO role_permissions (role_id, module, action) VALUES
     ($1, 'caisse', 'lire'), ($1, 'caisse', 'creer')`,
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
    await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM cash_registers WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM roles WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM structures WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('création de caisse (test direction)', () => {
  it.skipIf(!reachable)('crée une caisse fermée rattachée à l’agence', async () => {
    const created = (await asRequest({ tenantId, structureId: siegeId, userId: dgId }, () =>
      createRegister({
        name: 'Caisse Agence TESTCA',
        structureId: agenceId,
        fundFloor: 25_000,
        cashCap: 500_000,
        opCap: 200_000,
      })
    )) as { id: string; name: string; structureId: string; status: string; cashCap: string };
    expect(created.name).toBe('Caisse Agence TESTCA');
    expect(created.structureId).toBe(agenceId);
    expect(created.status).toBe('fermee');
    expect(Number(created.cashCap)).toBe(500_000);
  });

  it.skipIf(!reachable)('refuse une structure hors périmètre (agence orpheline)', async () => {
    await expect(
      asRequest({ tenantId, structureId: siegeId, userId: dgId }, () =>
        controller.createRegisterHandler(req(dgId), { name: 'Hors arbre', structureId: orphanId })
      )
    ).rejects.toThrow(/hors de votre périmètre/);
  });

  it.skipIf(!reachable)('exige la permission caisse.creer', async () => {
    await expect(
      asRequest({ tenantId, structureId: siegeId, userId: plainId }, () =>
        controller.createRegisterHandler(req(plainId), { name: 'Interdite', structureId: agenceId })
      )
    ).rejects.toThrow(/Permission caisse.creer requise/);
  });
});
