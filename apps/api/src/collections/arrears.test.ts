/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await */
// Scan des impayés (D3) : idempotence, plan d'escalade, régularisation, exclusions,
// relance, filtres. Base réelle ; le scan tourne hors requête (comme le planificateur).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';
import { createRule } from '../rules/rules.service.js';

import { executeCollectionAction, listArrears, runArrearsScan } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let agence: string;
let agence2: string;
let userId: string;
let contractId: string;
let contract2Id: string;
let instOld: string; // J+40
let instMid: string; // J+5
let instFuture: string;
let instRadie: string;

async function asRequest(structureId: string, fn: () => Promise<void>): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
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

async function mkContract(
  structureId: string,
  clientId: string,
  productId: string,
  no: string,
  status: string
): Promise<{ contractId: string; scheduleId: string }> {
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount,
       interest_rate, params_snapshot, issued_at, approved_by)
     VALUES ($1, $2, $3, $4, 'credit', $5, 400000, 0.24, '{}', now(), $6) RETURNING id`,
    [clientId, productId, structureId, no, status, userId]
  );
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id, generated_by) VALUES ($1, $2) RETURNING id`,
    [ct.rows[0].id, userId]
  );
  return { contractId: ct.rows[0].id, scheduleId: sch.rows[0].id };
}

async function mkInst(scheduleId: string, daysAgo: number, status = 'impayee'): Promise<string> {
  const r = await admin.query<{ id: string }>(
    `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, status)
     VALUES ($1, CURRENT_DATE - $2::int, 100000, 5000, 0, 105000, $3) RETURNING id`,
    [scheduleId, daysAgo, status]
  );
  return r.rows[0].id;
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
  await admin.query(`DELETE FROM products WHERE code = 'TESTARR-CREDIT'`);

  agence = await createStructureRow(admin, 'Agence Arriérés A', 'agence', undefined, 'Dakar');
  agence2 = await createStructureRow(admin, 'Agence Arriérés B', 'agence', undefined, 'Thiès');
  userId = await createUser(admin, 'arrears1@test.test', 'hash', agence);
  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('TESTARR-CREDIT', 'Crédit arriérés', 'credit_individuel', 'actif') RETURNING id`
  );
  const mkClient = async (structureId: string, last: string, phone: string) =>
    (
      await admin.query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
         VALUES ($1, 'Awa', $2, $3, 'valide', 'client') RETURNING id`,
        [structureId, last, phone]
      )
    ).rows[0].id;
  const c1 = await mkClient(agence, 'Ndiaye', '+221770000101');
  const c2 = await mkClient(agence2, 'Sow', '+221770000102');
  const k1 = await mkContract(agence, c1, p.rows[0].id, 'TESTARR-0001', 'impaye');
  contractId = k1.contractId;
  instOld = await mkInst(k1.scheduleId, 40);
  instMid = await mkInst(k1.scheduleId, 5);
  instFuture = (
    await admin.query<{ id: string }>(
      `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, status)
       VALUES ($1, CURRENT_DATE + 20, 100000, 5000, 0, 105000, 'a_venir') RETURNING id`,
      [k1.scheduleId]
    )
  ).rows[0].id;
  const k2 = await mkContract(agence2, c2, p.rows[0].id, 'TESTARR-0002', 'impaye');
  contract2Id = k2.contractId;
  await mkInst(k2.scheduleId, 10);
  const k3 = await mkContract(agence, c1, p.rows[0].id, 'TESTARR-0003', 'radie');
  instRadie = await mkInst(k3.scheduleId, 90);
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

describe('scan des impayés (D3)', () => {
  it("crée les impayés échus, ignore l'à-venir et les contrats radiés", async () => {
    if (!reachable) return;
    const s = await runArrearsScan();
    expect(s.created).toBe(3);
    const rows = await admin.query(`SELECT installment_id FROM arrears`);
    const ids = rows.rows.map(r => r.installment_id);
    expect(ids).toContain(instOld);
    expect(ids).toContain(instMid);
    expect(ids).not.toContain(instFuture);
    expect(ids).not.toContain(instRadie);
    const old = await admin.query(
      `SELECT days_overdue, status, next_action, collection_score FROM arrears WHERE installment_id = $1`,
      [instOld]
    );
    expect(old.rows[0]).toMatchObject({ days_overdue: 40, status: 'douteuse' });
    // Aucune action exécutée : première étape du plan (sms, J+1).
    expect(old.rows[0].next_action).toBe('sms');
    expect(old.rows[0].collection_score).toBe(0);
  });

  it('est idempotent : un second passage ne change rien', async () => {
    if (!reachable) return;
    const before = await admin.query(`SELECT id, updated_at FROM arrears ORDER BY id`);
    const s = await runArrearsScan();
    expect(s).toMatchObject({ created: 0, updated: 0, regularised: 0, total: 3 });
    const after = await admin.query(`SELECT id, updated_at FROM arrears ORDER BY id`);
    expect(after.rows).toEqual(before.rows);
  });

  it('une relance avance le plan et le scan la respecte', async () => {
    if (!reachable) return;
    const arrear = await admin.query<{ id: string }>(
      `SELECT id FROM arrears WHERE installment_id = $1`,
      [instMid]
    );
    await asRequest(agence, async () => {
      await executeCollectionAction({
        arrearId: arrear.rows[0].id,
        actionType: 'sms',
        executedBy: userId,
        result: 'répondu',
      });
    });
    const next = await admin.query(`SELECT next_action FROM arrears WHERE id = $1`, [
      arrear.rows[0].id,
    ]);
    expect(next.rows[0].next_action).toBe('appel');
    const s = await runArrearsScan();
    expect(s.updated).toBe(0);
    const after = await admin.query(`SELECT next_action FROM arrears WHERE id = $1`, [
      arrear.rows[0].id,
    ]);
    expect(after.rows[0].next_action).toBe('appel');
    // Relance sur un impayé inconnu : 404, pas 500.
    await expect(
      asRequest(agence, async () => {
        await executeCollectionAction({
          arrearId: '00000000-0000-0000-0000-000000000000',
          actionType: 'sms',
          executedBy: userId,
        });
      })
    ).rejects.toMatchObject({ status: 404 });
  });

  it('filtres ancienneté et agence, cloisonnement RLS', async () => {
    if (!reachable) return;
    const all = await listArrears();
    expect(all).toHaveLength(3);
    expect((await listArrears({ minDays: 30 })).map(a => a.daysOverdue)).toEqual([40]);
    const b = await listArrears({ structureId: agence2 });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({
      contractNo: 'TESTARR-0002',
      clientName: 'Awa Sow',
      amountDue: 105000,
    });
    expect(b[0].contractId).toBe(contract2Id);
    // Une requête scopée à l'agence A ne voit pas l'agence B.
    await asRequest(agence, async () => {
      const mine = await listArrears();
      expect(mine.every(a => a.structureId === agence)).toBe(true);
      expect(mine).toHaveLength(2);
    });
  });

  it('un impayé soldé passe en régularisé', async () => {
    if (!reachable) return;
    await admin.query(
      `UPDATE installments SET status = 'payee', paid_amount = total, paid_at = now() WHERE id = $1`,
      [instOld]
    );
    const s = await runArrearsScan();
    expect(s.regularised).toBe(1);
    const row = await admin.query(
      `SELECT status, next_action FROM arrears WHERE installment_id = $1`,
      [instOld]
    );
    expect(row.rows[0]).toMatchObject({ status: 'regularise', next_action: null });
    expect(await listArrears()).toHaveLength(2);
    expect(contractId).toBeTruthy();
  });

  // D7 (phase 5) : `recouvrement.escalade` n'était jamais lu par le scan — le
  // plan d'escalade restait figé (ESCALATION_STEPS) quelle que soit la
  // configuration dans /bo/parametrage. Vérifie qu'une règle active change
  // réellement la première action suggérée.
  it('une règle recouvrement.escalade active change le plan appliqué par le scan', async () => {
    if (!reachable) return;
    await asRequest(agence, async () => {
      await createRule(userId, {
        key: 'recouvrement.escalade',
        scopeType: 'global',
        value: { etapes: [{ jour: 1, action: 'visite' }] },
        status: 'actif',
      });
    });
    const original = await admin.query<{ client_id: string; product_id: string }>(
      `SELECT client_id, product_id FROM contracts WHERE id = $1`,
      [contractId]
    );
    const freshContract = await mkContract(
      agence,
      original.rows[0].client_id,
      original.rows[0].product_id,
      'TESTARR-0099',
      'impaye'
    );
    const freshInst = await mkInst(freshContract.scheduleId, 2);
    await runArrearsScan();
    const row = await admin.query<{ next_action: string }>(
      `SELECT next_action FROM arrears WHERE installment_id = $1`,
      [freshInst]
    );
    expect(row.rows[0].next_action).toBe('visite');
  });
});
