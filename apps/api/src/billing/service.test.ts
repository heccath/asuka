// Tests d'intégration Facturation (SP19-T1 — US-P-19 → 21).
// S'exécutent sur la base locale asuka.
// Scénario : tenant TESTBI, structure siège, opérateur.
// Vérifie :
//  1. generateInvoice : période sans activité → abonnement seul (US-P-19) ;
//  2. idempotence : régénérer la même période renvoie la même facture ;
//  3. consommation SMS (US-P-20) : 2 SMS → ligne sms sur la facture ;
//  4. paiement partiel → 'partielle' + solde (US-P-21) ;
//  5. paiement total → 'payee' ;
//  6. sur-paiement → refusé.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import { sendNotification } from '../notifications/service.js';

import { generateInvoice, getConsumption, listInvoices, payInvoice } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

const EMPTY_PERIOD = '2024-01';
const NOW = new Date();
const CURRENT_PERIOD = `${NOW.getUTCFullYear()}-${String(NOW.getUTCMonth() + 1).padStart(2, '0')}`;

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let structureId: string;
let userId: string;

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

async function cleanupTenant(id: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM billing_payments WHERE invoice_id IN (SELECT id FROM billing_invoices WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM billing_invoices WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM notification_deliveries WHERE notification_id IN
    (SELECT id FROM notifications WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM notifications WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [id]);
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTBI'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTBI', 'Tenant Billing', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone)
     VALUES ($1, 'siege', 'Siège Billing', 'Dakar') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'billing@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, structureId]
  );
  userId = u.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await cleanupTenant(tenantId);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('facturation (SP19)', () => {
  it.skipIf(!reachable)(
    'génère une facture sans activité → abonnement seul (US-P-19)',
    async () => {
      let invoice!: Awaited<ReturnType<typeof generateInvoice>>;
      await asRequest({ tenantId, structureId, userId }, async () => {
        invoice = await generateInvoice(userId, EMPTY_PERIOD);
      });
      expect(invoice.period).toBe(EMPTY_PERIOD);
      expect(invoice.status).toBe('emise');
      expect(invoice.amount).toBe(250000); // abonnement mensuel par défaut
      expect(invoice.lines).toHaveLength(1);
      expect(invoice.lines[0].type).toBe('abonnement');
    }
  );

  it.skipIf(!reachable)('est idempotente pour une même période (US-P-19)', async () => {
    let firstId!: string;
    let secondId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      firstId = (await generateInvoice(userId, EMPTY_PERIOD)).id;
      secondId = (await generateInvoice(userId, EMPTY_PERIOD)).id;
    });
    expect(secondId).toBe(firstId);
  });

  it.skipIf(!reachable)('compte la consommation SMS (US-P-20)', async () => {
    await asRequest({ tenantId, structureId, userId }, async () => {
      await sendNotification({
        recipientType: 'user',
        recipientId: userId,
        channel: 'sms',
        context: { message: 'Rappel échéance 1' },
      });
      await sendNotification({
        recipientType: 'user',
        recipientId: userId,
        channel: 'sms',
        context: { message: 'Rappel échéance 2' },
      });
    });

    let consumption!: Awaited<ReturnType<typeof getConsumption>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      consumption = await getConsumption(CURRENT_PERIOD);
    });
    expect(consumption.sms.qty).toBe(2);
    expect(consumption.sms.amount).toBe(50); // 2 × 25 FCFA

    let invoice!: Awaited<ReturnType<typeof generateInvoice>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      invoice = await generateInvoice(userId, CURRENT_PERIOD);
    });
    const smsLine = invoice.lines.find(l => l.type === 'sms');
    expect(smsLine).toBeDefined();
    expect(smsLine!.qty).toBe(2);
    expect(smsLine!.amount).toBe(50);
  });

  it.skipIf(!reachable)('enregistre un paiement partiel → partielle (US-P-21)', async () => {
    let invoice!: Awaited<ReturnType<typeof payInvoice>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      const list = await listInvoices();
      const target = list.find(i => i.period === EMPTY_PERIOD)!;
      invoice = await payInvoice(userId, target.id, {
        amount: 100000,
        method: 'mobile_money',
        reference: 'MM-2024-0001',
      });
    });
    expect(invoice.status).toBe('partielle');
    expect(invoice.amountPaid).toBe(100000);
    expect(invoice.balance).toBe(150000);
    expect(invoice.payments).toHaveLength(1);
    expect(invoice.payments[0].method).toBe('mobile_money');
  });

  it.skipIf(!reachable)('solde le reste → payee (US-P-21)', async () => {
    let invoice!: Awaited<ReturnType<typeof payInvoice>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      const list = await listInvoices();
      const target = list.find(i => i.period === EMPTY_PERIOD)!;
      invoice = await payInvoice(userId, target.id, {
        amount: 150000,
        method: 'virement',
      });
    });
    expect(invoice.status).toBe('payee');
    expect(invoice.amountPaid).toBe(250000);
    expect(invoice.balance).toBe(0);
    expect(invoice.payments).toHaveLength(2);
  });

  it.skipIf(!reachable)('refuse un sur-paiement (US-P-21)', async () => {
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        const list = await listInvoices();
        const target = list.find(i => i.period === EMPTY_PERIOD)!;
        await payInvoice(userId, target.id, { amount: 1, method: 'especes' });
      })
    ).rejects.toThrow(/solde/);
  });
});
