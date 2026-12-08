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
import { createRule, getRuleValue } from '../rules/rules.service.js';

import { CashController } from './cash.controller.js';
import { createRegister, openRegister, recordCashOperation } from './service.js';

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

  // Code `jrole_*` (convention des rôles de test, voir access2.test.ts) : les
  // rôles dg_cash/dg_groups/dg_roles/dg_structures ont été supprimés en phase
  // 4 (DEC-P4-roles) — réutiliser leur ancien code créerait un conflit avec
  // l'invariant du seed 0012 qui vérifie leur absence.
  const roleId = await createTestRole(admin, 'jrole_cash_dg', 'DG', {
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

  // D7 (phase 5) : une caisse sans opCap configuré (0, valeur par défaut de la
  // colonne) n'avait JAMAIS de plafond — `caisse.plafond_operation` comble ce
  // trou plutôt que d'exiger un opCap sur chaque caisse.
  it.skipIf(!reachable)(
    'applique caisse.plafond_operation quand opCap vaut 0 (non configuré)',
    async () => {
      const registerId = (await asRequest({ structureId: siegeId, userId: dgId }, () =>
        createRegister({ name: 'Caisse sans opCap', structureId: agenceId, opCap: 0 })
      )) as { id: string };
      await asRequest({ structureId: siegeId, userId: dgId }, async () => {
        await openRegister(registerId.id, dgId, 0);
        await createRule(dgId, {
          key: 'caisse.plafond_operation',
          scopeType: 'global',
          value: { montant: 10_000, devise: 'XOF' },
          status: 'actif',
        });
      });
      const op = await asRequest({ structureId: siegeId, userId: dgId }, () =>
        recordCashOperation({
          registerId: registerId.id,
          type: 'encaissement',
          category: 'autre',
          amount: 50_000,
          requestedBy: dgId,
        })
      );
      expect((op as { requiresSecondValidation: boolean }).requiresSecondValidation).toBe(true);
    }
  );

  // Phase 6 (LCB-FT) : un décaissement vers un client gelé est bloqué, et un
  // encaissement d'un montant atteignant le seuil génère une déclaration
  // automatique (aml_alerts/aml_declarations, CONF-LCB01-05).
  it.skipIf(!reachable)('refuse un décaissement vers un client gelé', async () => {
    const registerId = (await asRequest({ structureId: siegeId, userId: dgId }, () =>
      createRegister({ name: 'Caisse gel', structureId: agenceId, opCap: 10_000_000 })
    )) as { id: string };
    await asRequest({ structureId: siegeId, userId: dgId }, () =>
      openRegister(registerId.id, dgId, 100_000)
    );
    const gelClient = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, aml_status, status)
         VALUES ($1, 'Test', 'Gel', '771110099', 'valide', 'gel', 'client') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    await expect(
      asRequest({ structureId: siegeId, userId: dgId }, () =>
        recordCashOperation({
          registerId: registerId.id,
          type: 'decaissement',
          category: 'autre',
          amount: 5_000,
          clientId: gelClient,
          requestedBy: dgId,
        })
      )
    ).rejects.toThrow(/gelés/);
  });

  it.skipIf(!reachable)(
    'déclare automatiquement une opération en espèces atteignant le seuil CENTIF',
    async () => {
      const registerId = (await asRequest({ structureId: siegeId, userId: dgId }, () =>
        createRegister({ name: 'Caisse seuil', structureId: agenceId, opCap: 100_000_000 })
      )) as { id: string };
      await asRequest({ structureId: siegeId, userId: dgId }, () =>
        openRegister(registerId.id, dgId, 0)
      );
      const client = await admin
        .query<{ id: string }>(
          `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, aml_status, status)
           VALUES ($1, 'Test', 'Seuil', '771110098', 'valide', 'ok', 'client') RETURNING id`,
          [agenceId]
        )
        .then(r => r.rows[0].id);
      const threshold = await asRequest({ structureId: siegeId, userId: dgId }, () =>
        getRuleValue('aml.seuil_declaration_especes', { structureId: agenceId })
      );
      const op = (await asRequest({ structureId: siegeId, userId: dgId }, () =>
        recordCashOperation({
          registerId: registerId.id,
          type: 'encaissement',
          category: 'autre',
          amount: (threshold as { montant: number }).montant,
          clientId: client,
          requestedBy: dgId,
        })
      )) as { id: string };
      const declared = await admin.query<{ declared_to: string }>(
        `SELECT d.declared_to FROM aml_declarations d
         JOIN aml_alerts a ON a.id = d.alert_id
         WHERE a.triggering_tx = $1 AND a.client_id = $2`,
        [op.id, client]
      );
      expect(declared.rows).toHaveLength(1);
      expect(declared.rows[0].declared_to).toBe('CENTIF');
    }
  );
});
