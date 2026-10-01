// Tests d'intégration — création de caisse rattachée à une agence (test
// direction, POST /api/v1/cash/registers) :
//   1. createRegister : caisse créée fermée, structure_id rattachée ;
//   2. refus hors périmètre (agence hors de l'arbre visible) ;
//   3. gate caisse.creer requis (utilisateur sans permission → 403).
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { CashController } from './cash.controller.js';
import { createRegister } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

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
  ctx: { structureId: string; userId: string },
  fn: () => Promise<unknown>
): Promise<unknown> {
  const client = await appPool.connect();
  await client.query('BEGIN');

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

  // Opérateur unique (ADR-007) : purge globale, pas de tenant de test.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);

  siegeId = await createStructureRow(admin, 'Siège TESTCA', 'siege');
  agenceId = await createStructureRow(admin, 'Agence TESTCA', 'agence', siegeId);
  orphanId = await createStructureRow(admin, 'Agence orpheline', 'agence');

  dgId = await createUser(admin, 'dg-ca@test.test', 'hash', siegeId);
  plainId = await createUser(admin, 'plain-ca@test.test', 'hash', siegeId);

  const roleId = await createTestRole(admin, 'dg_cash', 'DG', {
    permissions: [
      { module: 'caisse', action: 'lire' },
      { module: 'caisse', action: 'creer' },
    ],
  });
  await assignRole(admin, dgId, roleId);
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

describe('création de caisse (test direction)', () => {
  it.skipIf(!reachable)('crée une caisse fermée rattachée à l’agence', async () => {
    const created = (await asRequest({ structureId: siegeId, userId: dgId }, () =>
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
      asRequest({ structureId: siegeId, userId: dgId }, () =>
        controller.createRegisterHandler(req(dgId), { name: 'Hors arbre', structureId: orphanId })
      )
    ).rejects.toThrow(/hors de votre périmètre/);
  });

  it.skipIf(!reachable)('exige la permission caisse.creer', async () => {
    await expect(
      asRequest({ structureId: siegeId, userId: plainId }, () =>
        controller.createRegisterHandler(req(plainId), { name: 'Interdite', structureId: agenceId })
      )
    ).rejects.toThrow(/Permission caisse.creer requise/);
  });
});
