// Tests d'intégration Facturation (D10d) — lecture des factures, de leur détail
// et de la consommation. Base réelle.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { getConsumption, getInvoiceDetail, listInvoices } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let structureId: string;
let userId: string;
let invoiceId: string;

async function asRequest<T>(fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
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

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  structureId = await createStructureRow(admin, 'Siège Facturation', 'siege', undefined, 'Dakar');
  userId = await createUser(admin, 'facturation@test.test', 'hash', structureId);

  invoiceId = (
    await admin.query<{ id: string }>(
      `INSERT INTO billing_invoices (period, status, amount, amount_paid)
       VALUES ('2026-10-01', 'partielle', 300000, 200000) RETURNING id`
    )
  ).rows[0].id;
  await admin.query(
    `INSERT INTO billing_invoices (period, status, amount, amount_paid) VALUES ('2026-09-01', 'payee', 250000, 250000)`
  );
  await admin.query(
    `INSERT INTO billing_line_items (invoice_id, type, qty, unit_price, amount) VALUES
       ($1, 'abonnement', 1, 250000, 250000),
       ($1, 'sms', 500, 100, 50000)`,
    [invoiceId]
  );
  await admin.query(
    `INSERT INTO billing_payments (invoice_id, amount, method, reference, received_by)
     VALUES ($1, 200000, 'virement', 'VIR-001', $2)`,
    [invoiceId, userId]
  );
  // Consommation du mois courant : 2 envois SMS facturés 25 FCFA pièce.
  const clientId = (
    await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
       VALUES ($1, 'C', 'Conso', '+221770200001', 'valide', 'client') RETURNING id`,
      [structureId]
    )
  ).rows[0].id;
  const notif = (
    await admin.query<{ id: string }>(
      `INSERT INTO notifications (recipient_type, recipient_id, status) VALUES ('client', $1, 'envoyee') RETURNING id`,
      [clientId]
    )
  ).rows[0].id;
  await admin.query(
    `INSERT INTO notification_deliveries (notification_id, channel, delivered_at, cost)
     VALUES ($1, 'sms', now(), 25), ($1, 'sms', now(), 25), ($1, 'email', now(), 0)`,
    [notif]
  );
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

describe('facturation (D10d)', () => {
  it.skipIf(!reachable)('liste les factures, la plus récente d’abord', async () => {
    const list = await asRequest(() => listInvoices());
    expect(list.map(i => i.period)).toEqual(['2026-10', '2026-09']);
    expect(list[0]).toMatchObject({
      status: 'partielle',
      amount: '300000.00',
      amount_paid: '200000.00',
    });
  });

  it.skipIf(!reachable)('détaille lignes et règlements d’une facture', async () => {
    const d = await asRequest(() => getInvoiceDetail(invoiceId));
    expect(d.lines.map(l => l.type)).toEqual(['abonnement', 'sms']);
    expect(d.payments).toHaveLength(1);
    expect(d.payments[0]).toMatchObject({ method: 'virement', reference: 'VIR-001' });
  });

  it.skipIf(!reachable)('facture inconnue ou identifiant invalide → 404', async () => {
    await expect(asRequest(() => getInvoiceDetail('pas-un-uuid'))).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      asRequest(() => getInvoiceDetail('00000000-0000-0000-0000-000000000000'))
    ).rejects.toMatchObject({ status: 404 });
  });

  it.skipIf(!reachable)('agrège la consommation facturée et celle du mois courant', async () => {
    const c = await asRequest(() => getConsumption());
    const sms = c.consumption.find(l => l.period === '2026-10' && l.type === 'sms');
    expect(sms).toMatchObject({ qty: 500, amount: '50000.00' });
    const live = c.currentMonth.byChannel.find(x => x.channel === 'sms');
    expect(live).toMatchObject({ count: 2, cost: '50.00' });
  });
});
