// Tests d'intégration — synchronisation hors-ligne (phase 8, fin-E2).
// Vérifie :
//   1. idempotence stricte : le même client_uuid repoussé deux fois ne
//      retraite jamais l'opération (réponse réentrante) ;
//   2. prospect créé hors-ligne (entity_type 'prospect') ;
//   3. relance terrain rattachée au dernier impayé actif ('collection_action') ;
//   4. encaissement hors-ligne d'une échéance ('repayment' / type 'echeance')
//      — le scénario exact du critère de sortie de la phase : l'opération se
//      synchronise, produit l'écriture et le reçu définitif, sans doublon
//      après reprise réseau (repoussée deux fois) ;
//   5. type non pris en charge (savings_txn/cash_op) → rejeté explicitement,
//      jamais deviné ni perdu silencieusement.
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

import { catalogDelta, pull, pushBatch } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let structureId: string;
let agentId: string;
let productId: string;

async function asRequest<T>(fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
  await client.query('SELECT app_set_current_user($1)', [agentId]);
  try {
    const out = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function newContractWithArrear(contractNo: string, clientId: string): Promise<string> {
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, issued_at)
     VALUES ($1, $2, $3, $4, 'credit', 'actif', 300000, 0.2, now()) RETURNING id`,
    [clientId, productId, structureId, contractNo]
  );
  const contractId = ct.rows[0].id;
  // BUG B22 (campagne de recette) : `recordRepayment` exige désormais un
  // décaissement réel avant d'accepter un remboursement.
  await admin.query(
    `INSERT INTO disbursements (contract_id, gross_amount, net_amount, status) VALUES ($1, 300000, 300000, 'execute')`,
    [contractId]
  );
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id) VALUES ($1) RETURNING id`,
    [contractId]
  );
  const inst = await admin.query<{ id: string }>(
    `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, paid_amount, status)
     VALUES ($1, CURRENT_DATE - 10, 300000, 0, 0, 300000, 0, 'impayee') RETURNING id`,
    [sch.rows[0].id]
  );
  await admin.query(
    `INSERT INTO arrears (contract_id, installment_id, due_date, days_overdue, status)
     VALUES ($1, $2, CURRENT_DATE - 10, 10, 'sous_surveillance')`,
    [contractId, inst.rows[0].id]
  );
  return contractId;
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(`DELETE FROM products WHERE code = 'TESTSYNC-CREDIT'`);
  structureId = await createStructureRow(admin, 'Agence Sync', 'agence', undefined, 'Dakar');
  agentId = await createUser(admin, 'sync-agent@test.test', 'hash', structureId);
  const roleId = await createTestRole(admin, 'sync_agent', 'Agent Sync', {
    permissions: [
      { module: 'credits', action: 'creer' },
      { module: 'clients', action: 'creer' },
      { module: 'recouvrement', action: 'executer' },
      { module: 'caisse', action: 'encaisser' },
    ],
  });
  await assignRole(admin, agentId, roleId);
  productId = (
    await admin.query<{ id: string }>(
      `INSERT INTO products (code, name, type, status) VALUES ('TESTSYNC-CREDIT', 'Credit Sync', 'credit_individuel', 'actif') RETURNING id`
    )
  ).rows[0].id;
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

describe('Synchronisation hors-ligne — push (phase 8, fin-E2)', () => {
  it.skipIf(!reachable)('crée un prospect hors-ligne (entity_type prospect)', async () => {
    const clientUuid = '11111111-1111-1111-1111-111111111111';
    const result = await asRequest(() =>
      pushBatch(agentId, 'device-A', [
        {
          client_uuid: clientUuid,
          entity_type: 'prospect',
          payload: { nom: 'Diallo', telephone: '+221771119001', zone: 'Dakar' },
          emitted_at: new Date().toISOString(),
        },
      ])
    );
    expect(result.accepted).toHaveLength(1);
    expect(result.accepted[0].status).toBe('traitee');
    expect(result.accepted[0].receipt_no).toMatch(/^R-\d{8}-\d{4}$/);
    const client = await admin.query<{ last_name: string; phone: string }>(
      `SELECT last_name, phone FROM clients WHERE phone = '+221771119001'`
    );
    expect(client.rows).toHaveLength(1);
    expect(client.rows[0].last_name).toBe('Diallo');
  });

  it.skipIf(!reachable)(
    'idempotence stricte : le même client_uuid repoussé deux fois ne crée qu’un client',
    async () => {
      const clientUuid = '22222222-2222-2222-2222-222222222222';
      const op = {
        client_uuid: clientUuid,
        entity_type: 'prospect' as const,
        payload: { nom: 'Ndao', telephone: '+221771119002', zone: 'Dakar' },
      };
      const first = await asRequest(() => pushBatch(agentId, 'device-A', [op]));
      const second = await asRequest(() => pushBatch(agentId, 'device-A', [op]));
      expect(first.accepted[0].status).toBe('traitee');
      expect(second.accepted[0].receipt_no).toBe(first.accepted[0].receipt_no);
      const count = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE phone = '+221771119002'`
      );
      expect(count.rows[0].n).toBe(1);
    }
  );

  it.skipIf(!reachable)(
    'relance terrain rattachée au dernier impayé actif du client (collection_action)',
    async () => {
      const clientId = await admin
        .query<{ id: string }>(
          `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
           VALUES ($1, 'Relance', 'Client', '+221771119003', 'valide', 'client') RETURNING id`,
          [structureId]
        )
        .then(r => r.rows[0].id);
      await newContractWithArrear('TESTSYNC-0001', clientId);
      const clientUuid = '33333333-3333-3333-3333-333333333333';
      const result = await asRequest(() =>
        pushBatch(agentId, 'device-A', [
          {
            client_uuid: clientUuid,
            entity_type: 'collection_action',
            payload: {
              client_uuid: clientId,
              client_nom: 'Relance Client',
              action: 'visite',
              resultat: 'promesse_paiement',
              commentaire: 'Paiera vendredi',
            },
          },
        ])
      );
      expect(result.accepted).toHaveLength(1);
      expect(result.accepted[0].status).toBe('traitee');
      const row = await admin.query<{ action_type: string; result: string }>(
        `SELECT ca.action_type, ca.result FROM collection_actions ca
         JOIN arrears a ON a.id = ca.arrear_id JOIN contracts c ON c.id = a.contract_id
         WHERE c.client_id = $1`,
        [clientId]
      );
      expect(row.rows).toHaveLength(1);
      expect(row.rows[0].action_type).toBe('visite');
      expect(row.rows[0].result).toContain('promesse_paiement');
    }
  );

  it.skipIf(!reachable)(
    'encaissement hors-ligne d’une échéance (repayment/echeance) — critère de sortie de la phase',
    async () => {
      const clientId = await admin
        .query<{ id: string }>(
          `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
           VALUES ($1, 'Encaiss', 'Offline', '+221771119004', 'valide', 'client') RETURNING id`,
          [structureId]
        )
        .then(r => r.rows[0].id);
      const contractId = await newContractWithArrear('TESTSYNC-0002', clientId);
      const clientUuid = '44444444-4444-4444-4444-444444444444';
      const op = {
        client_uuid: clientUuid,
        entity_type: 'repayment' as const,
        payload: {
          client_uuid: clientId,
          client_nom: 'Encaiss Offline',
          type: 'echeance',
          montant: 300000,
          reference_contrat: 'TESTSYNC-0002',
        },
      };
      const first = await asRequest(() => pushBatch(agentId, 'device-A', [op]));
      expect(first.accepted).toHaveLength(1);
      expect(first.accepted[0].status).toBe('traitee');
      expect(first.accepted[0].receipt_no).toMatch(/^R-\d{8}-\d{4}$/);
      const inst = await admin.query<{ status: string }>(
        `SELECT status FROM installments i JOIN loan_schedules s ON s.id = i.schedule_id WHERE s.contract_id = $1`,
        [contractId]
      );
      expect(inst.rows[0].status).toBe('payee');

      // Reprise réseau : le même lot est repoussé une seconde fois — aucun
      // doublon d'écriture (un seul repayment).
      const second = await asRequest(() => pushBatch(agentId, 'device-A', [op]));
      expect(second.accepted[0].receipt_no).toBe(first.accepted[0].receipt_no);
      const repaymentCount = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM repayments WHERE contract_id = $1`,
        [contractId]
      );
      expect(repaymentCount.rows[0].n).toBe(1);
    }
  );

  it.skipIf(!reachable)(
    'type non pris en charge (savings_txn) : rejeté explicitement, jamais deviné',
    async () => {
      const result = await asRequest(() =>
        pushBatch(agentId, 'device-A', [
          {
            client_uuid: '55555555-5555-5555-5555-555555555555',
            entity_type: 'savings_txn',
            payload: { client_uuid: 'whatever', type: 'depot', montant: 10000 },
          },
        ])
      );
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0].error?.code).toBe('NOT_IMPLEMENTED');
    }
  );

  it.skipIf(!reachable)(
    'opération invalide (champ manquant) : rejetée, jamais mise en file',
    async () => {
      const result = await asRequest(() =>
        pushBatch(agentId, 'device-A', [
          { client_uuid: '', entity_type: 'prospect', payload: {} } as unknown as Parameters<
            typeof pushBatch
          >[2][number],
        ])
      );
      expect(result.rejected).toHaveLength(1);
    }
  );

  it.skipIf(!reachable)('catalog/product : expose le produit créé pour ce test', async () => {
    const items = await asRequest(() => catalogDelta('product'));
    expect(items.some(i => i.data.code === 'TESTSYNC-CREDIT')).toBe(true);
  });

  it.skipIf(!reachable)(
    'catalog/exchange_rate : toujours vide, jamais 404 (mono-devise XOF)',
    async () => {
      const items = await asRequest(() => catalogDelta('exchange_rate'));
      expect(items).toEqual([]);
    }
  );

  it.skipIf(!reachable)('pull : renvoie les reçus non encore acquittés de l’appareil', async () => {
    const clientUuid = '66666666-6666-6666-6666-666666666666';
    await asRequest(() =>
      pushBatch(agentId, 'device-pull', [
        {
          client_uuid: clientUuid,
          entity_type: 'prospect',
          payload: { nom: 'Pull', telephone: '+221771119006', zone: 'Dakar' },
        },
      ])
    );
    const result = await asRequest(() => pull(agentId, 'device-pull'));
    expect(result.receipts.some(r => r.client_uuid === clientUuid)).toBe(true);
    expect(Array.isArray(result.entities)).toBe(true);
  });
});
