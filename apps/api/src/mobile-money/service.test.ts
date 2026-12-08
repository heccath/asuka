// Tests d'intégration — Mobile Money (phase 7, fin-B7). Vérifie :
//   1. réception webhook → rapprochement automatique (installment payée,
//      transit soldé après application) ;
//   2. idempotence stricte : deux notifications du même paiement ne créent
//      qu'UNE ligne ni qu'UN remboursement ;
//   3. contrat inconnu → 404 ;
//   4. contrat dans un état qui refuse le remboursement → paiement reste en
//      transit (pas de perte silencieuse de l'argent reçu).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import { createStructureRow, operatorId, resetBusinessData } from '../db/operator-fixtures.js';

import { receiveMobileMoneyWebhook } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let structureId: string;
let clientId: string;
let productId: string;

async function asRequest<T>(fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

async function newContract(
  contractNo: string,
  status = 'actif',
  amount = 300_000
): Promise<string> {
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, issued_at)
     VALUES ($1, $2, $3, $4, 'credit', $5, $6, 0.2, now()) RETURNING id`,
    [clientId, productId, structureId, contractNo, status, amount]
  );
  const contractId = ct.rows[0].id;
  // BUG B22 (campagne de recette) : `recordRepayment` exige désormais un
  // décaissement réel avant d'accepter un remboursement.
  await admin.query(
    `INSERT INTO disbursements (contract_id, gross_amount, net_amount, status) VALUES ($1, $2, $2, 'execute')`,
    [contractId, amount]
  );
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id) VALUES ($1) RETURNING id`,
    [contractId]
  );
  await admin.query(
    `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, paid_amount, status)
     VALUES ($1, CURRENT_DATE, $2, 0, 0, $2, 0, 'a_venir')`,
    [sch.rows[0].id, amount]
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
  await admin.query(`DELETE FROM products WHERE code = 'TESTMM-CREDIT'`);
  structureId = await createStructureRow(admin, 'Agence MobileMoney', 'agence', undefined, 'Dakar');
  clientId = (
    await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
       VALUES ($1, 'MM', 'Client', '+221770002001', 'valide', 'client') RETURNING id`,
      [structureId]
    )
  ).rows[0].id;
  productId = (
    await admin.query<{ id: string }>(
      `INSERT INTO products (code, name, type, status) VALUES ('TESTMM-CREDIT', 'Credit MM', 'credit_individuel', 'actif') RETURNING id`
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

describe('Mobile Money — webhook (phase 7, fin-B7)', () => {
  it.skipIf(!reachable)(
    'rapproche automatiquement un paiement reçu sur un contrat actif',
    async () => {
      const contractId = await newContract('TESTMM-0001');
      const result = await asRequest(() =>
        receiveMobileMoneyWebhook({
          provider: 'wave',
          providerTransactionId: 'wave-tx-0001',
          contractNo: 'TESTMM-0001',
          amount: 300_000,
        })
      );
      expect(result.status).toBe('rapproche');
      const payment = await admin.query<{ status: string; contract_id: string }>(
        `SELECT status, contract_id FROM mobile_money_payments WHERE id = $1`,
        [result.paymentId]
      );
      expect(payment.rows[0].status).toBe('rapproche');
      expect(payment.rows[0].contract_id).toBe(contractId);
      const inst = await admin.query<{ status: string }>(
        `SELECT status FROM installments i JOIN loan_schedules s ON s.id = i.schedule_id
         WHERE s.contract_id = $1`,
        [contractId]
      );
      expect(inst.rows[0].status).toBe('payee');
      // Rapproché : l'argent n'est plus « en transit ».
      const transit = await admin.query<{ balance: string }>(
        `SELECT ta.balance FROM transit_accounts ta
         JOIN mobile_money_payments p ON p.transit_account_id = ta.id
         WHERE p.id = $1`,
        [result.paymentId]
      );
      expect(Number(transit.rows[0].balance)).toBe(0);
    }
  );

  it.skipIf(!reachable)(
    'idempotence stricte : deux notifications du même paiement ne créent qu’une seule ligne',
    async () => {
      await newContract('TESTMM-0002');
      const first = await asRequest(() =>
        receiveMobileMoneyWebhook({
          provider: 'orange_money',
          providerTransactionId: 'om-tx-dup-0001',
          contractNo: 'TESTMM-0002',
          amount: 150_000,
        })
      );
      expect(first.status).toBe('rapproche');
      const second = await asRequest(() =>
        receiveMobileMoneyWebhook({
          provider: 'orange_money',
          providerTransactionId: 'om-tx-dup-0001',
          contractNo: 'TESTMM-0002',
          amount: 150_000,
        })
      );
      expect(second.status).toBe('duplicate');
      expect(second.paymentId).toBe(first.paymentId);
      const count = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM mobile_money_payments
         WHERE provider = 'orange_money' AND provider_transaction_id = 'om-tx-dup-0001'`
      );
      expect(count.rows[0].n).toBe(1);
      const repayments = await admin.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM repayments WHERE channel = 'mobile_money'
         AND contract_id IN (SELECT id FROM contracts WHERE contract_no = 'TESTMM-0002')`
      );
      expect(repayments.rows[0].n).toBe(1);
    }
  );

  it.skipIf(!reachable)('contrat inconnu : 404', async () => {
    await expect(
      asRequest(() =>
        receiveMobileMoneyWebhook({
          provider: 'wave',
          providerTransactionId: 'wave-tx-unknown',
          contractNo: 'TESTMM-INEXISTANT',
          amount: 50_000,
        })
      )
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it.skipIf(!reachable)(
    'contrat déjà soldé : le paiement reste en transit (pas de perte silencieuse)',
    async () => {
      await newContract('TESTMM-0003', 'solde');
      const result = await asRequest(() =>
        receiveMobileMoneyWebhook({
          provider: 'wave',
          providerTransactionId: 'wave-tx-solde-0001',
          contractNo: 'TESTMM-0003',
          amount: 75_000,
        })
      );
      expect(result.status).toBe('recu');
      const transit = await admin.query<{ balance: string }>(
        `SELECT ta.balance FROM transit_accounts ta
         JOIN mobile_money_payments p ON p.transit_account_id = ta.id
         WHERE p.id = $1`,
        [result.paymentId]
      );
      expect(Number(transit.rows[0].balance)).toBeGreaterThanOrEqual(75_000);
    }
  );
});
