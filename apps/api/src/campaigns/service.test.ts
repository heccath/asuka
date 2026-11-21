// Tests d'intégration Campagnes de relance (D10a) — base réelle.
// Vérifie : validation, cycle brouillon → planifiée → terminée, exécution avec
// suivi des envois (envoyé / échec / ignoré), cible « clients en retard »,
// planificateur (`runDueCampaigns`) et récurrence.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';
import {
  setNotificationSender,
  type NotificationMessage,
  type NotificationSender,
} from '../notifications/service.js';

import {
  cancelCampaign,
  createCampaign,
  deleteCampaign,
  getCampaign,
  listCampaigns,
  nextRunAfter,
  previewAudience,
  runCampaign,
  runDueCampaigns,
  scheduleCampaign,
  updateCampaign,
  validateCampaignInput,
  type CampaignInput,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let structureId: string;
let userId: string;

const sent: NotificationMessage[] = [];
const FAILING_PHONE = '+221770009999';
const capturingSender: NotificationSender = {
  send(message) {
    if (message.recipient === FAILING_PHONE) {
      return Promise.reject(new Error('Passerelle SMS indisponible'));
    }
    sent.push(message);
    return Promise.resolve({ providerRef: 'ref-test' });
  },
};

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

async function mkClient(
  last: string,
  phone: string | null,
  opts: { status?: string; aml?: string; email?: string } = {}
): Promise<string> {
  const r = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, first_name, last_name, phone, email, kyc_status, status, aml_status)
     VALUES ($1, 'Test', $2, $3, $4, 'valide', $5, $6) RETURNING id`,
    [structureId, last, phone, opts.email ?? null, opts.status ?? 'client', opts.aml ?? 'ok']
  );
  return r.rows[0].id;
}

const base = (over: Partial<CampaignInput> = {}): CampaignInput => ({
  name: 'Relance test',
  channel: 'sms',
  templateCode: null,
  messageBody: 'Bonjour {prenom}, rappel du {date}.',
  audience: { segment: 'clients_actifs' },
  ...over,
});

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
  structureId = await createStructureRow(admin, 'Siège Campagnes', 'siege', undefined, 'Dakar');
  userId = await createUser(admin, 'campagnes@test.test', 'hash', structureId);
  setNotificationSender(capturingSender);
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

describe('campagnes de relance (D10a)', () => {
  it('valide les entrées (modèle ou message, canal, cible, récurrence)', () => {
    expect(() => validateCampaignInput({ name: 'x', channel: 'sms', audience: {} })).toThrow(
      /templateCode ou messageBody/
    );
    expect(() =>
      validateCampaignInput({
        name: 'x',
        channel: 'pigeon',
        messageBody: 'a',
        audience: { segment: 'clients_actifs' },
      })
    ).toThrow(/channel invalide/);
    expect(() =>
      validateCampaignInput({
        name: 'x',
        channel: 'sms',
        messageBody: 'a',
        audience: { segment: 'liste', clientIds: ['pas-un-uuid'] },
      })
    ).toThrow(/clientIds/);
    expect(() =>
      validateCampaignInput({
        name: 'x',
        channel: 'sms',
        messageBody: 'a',
        recurrence: 'annuel',
        audience: { segment: 'clients_actifs' },
      })
    ).toThrow(/recurrence invalide/);
    const ok = validateCampaignInput({
      name: ' Relance ',
      channel: 'sms',
      messageBody: 'a',
      scheduledAt: '2030-01-01T08:00:00Z',
      audience: { segment: 'clients_en_retard', minDaysOverdue: 7 },
    });
    expect(ok.name).toBe('Relance');
    expect(ok.audience).toEqual({ segment: 'clients_en_retard', minDaysOverdue: 7 });
  });

  it('calcule la prochaine échéance selon la récurrence', () => {
    const base0 = new Date('2030-01-31T08:00:00Z');
    const now = new Date('2030-02-10T00:00:00Z');
    expect(nextRunAfter(base0, 'unique', now)).toBeNull();
    expect(nextRunAfter(base0, 'quotidien', now)?.toISOString()).toBe('2030-02-10T08:00:00.000Z');
    expect(nextRunAfter(base0, 'hebdomadaire', now)?.toISOString()).toBe(
      '2030-02-14T08:00:00.000Z'
    );
  });

  it.skipIf(!reachable)(
    'exécute une campagne : envoyé / échec / ignoré (gel LCB-FT, sans contact)',
    async () => {
      sent.length = 0;
      const ok = await mkClient('Diop', '+221770000001');
      const noPhone = await mkClient('SansTel', null);
      const frozen = await mkClient('Gele', '+221770000002', { aml: 'gel' });
      const failing = await mkClient('Panne', FAILING_PHONE);
      const campaign = await asRequest(() =>
        createCampaign(
          userId,
          base({
            name: 'Rappel liste',
            audience: { segment: 'liste', clientIds: [ok, noPhone, frozen, failing] },
          })
        )
      );
      expect(campaign.status).toBe('en_preparation');

      const run = await asRequest(() => runCampaign(campaign.id));
      expect(run).toMatchObject({ total: 4, envoye: 1, echec: 1, ignore: 2 });
      expect(sent).toHaveLength(1);
      expect(sent[0].recipient).toBe('+221770000001');
      expect(sent[0].body).toContain('Bonjour Test');

      const detail = await asRequest(() => getCampaign(campaign.id));
      expect(detail.campaign.stats).toEqual({ envoye: 1, echec: 1, ignore: 2 });
      expect(detail.dispatches).toHaveLength(4);
      const failed = detail.dispatches.find(d => d.status === 'echec');
      expect(failed?.error).toMatch(/indisponible/);
      expect(detail.dispatches.find(d => d.clientId === frozen)?.error).toMatch(/gelé/);
      // Campagne unique : une fois exécutée, elle est terminée.
      expect(detail.campaign.status).toBe('terminee');
      expect(detail.campaign.lastRunAt).not.toBeNull();
    }
  );

  it.skipIf(!reachable)('cible les clients en retard selon le seuil de jours', async () => {
    sent.length = 0;
    const productId = (
      await admin.query<{ id: string }>(
        `INSERT INTO products (code, name, type, status)
         VALUES ('TESTCAMP-CREDIT', 'Crédit campagne', 'credit_individuel', 'actif')
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id`
      )
    ).rows[0].id;
    const late = await mkClient('Retard', '+221770000010');
    const contract = (
      await admin.query<{ id: string }>(
        `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount,
           interest_rate, params_snapshot, issued_at, approved_by)
         VALUES ($1, $2, $3, 'TESTCAMP-0001', 'credit', 'impaye', 400000, 0.24, '{}', now(), $4) RETURNING id`,
        [late, productId, structureId, userId]
      )
    ).rows[0].id;
    const sched = (
      await admin.query<{ id: string }>(
        `INSERT INTO loan_schedules (contract_id, generated_by) VALUES ($1, $2) RETURNING id`,
        [contract, userId]
      )
    ).rows[0].id;
    const inst = (
      await admin.query<{ id: string }>(
        `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, status, paid_amount)
         VALUES ($1, CURRENT_DATE - 10, 100000, 5000, 0, 105000, 'impayee', 5000) RETURNING id`,
        [sched]
      )
    ).rows[0].id;
    await admin.query(
      `INSERT INTO arrears (contract_id, installment_id, due_date, days_overdue, status)
       VALUES ($1, $2, CURRENT_DATE - 10, 10, 'sous_surveillance')`,
      [contract, inst]
    );

    const wide = await asRequest(() =>
      previewAudience({ segment: 'clients_en_retard', minDaysOverdue: 5 }, 'sms')
    );
    expect(wide.total).toBe(1);
    expect(wide.reachable).toBe(1);
    const strict = await asRequest(() =>
      previewAudience({ segment: 'clients_en_retard', minDaysOverdue: 15 }, 'sms')
    );
    expect(strict.total).toBe(0);

    const campaign = await asRequest(() =>
      createCampaign(
        userId,
        base({
          name: 'Retards 5 j',
          messageBody: 'Bonjour {nom}, {montant} à régler.',
          audience: { segment: 'clients_en_retard', minDaysOverdue: 5 },
        })
      )
    );
    const run = await asRequest(() => runCampaign(campaign.id));
    expect(run.envoye).toBe(1);
    expect(sent[0].body).toContain('100');
    expect(sent[0].body).toMatch(/000 FCFA/);
  });

  it.skipIf(!reachable)(
    'planifie puis exécute via le planificateur (unique → terminée)',
    async () => {
      sent.length = 0;
      const c = await mkClient('Planif', '+221770000020');
      const future = new Date(Date.now() + 3600e3);
      const campaign = await asRequest(() =>
        createCampaign(
          userId,
          base({
            name: 'Planifiée',
            audience: { segment: 'liste', clientIds: [c] },
            scheduledAt: future,
          })
        )
      );
      // brouillon sans date → refus ; avec date passée → refus
      await expect(
        asRequest(async () => {
          const noDate = await createCampaign(userId, base({ name: 'Sans date' }));
          await scheduleCampaign(noDate.id);
        })
      ).rejects.toThrow(/date de planification/);

      const scheduled = await asRequest(() => scheduleCampaign(campaign.id));
      expect(scheduled.status).toBe('active');
      expect(scheduled.nextRunAt?.getTime()).toBe(future.getTime());

      // Pas encore échue : le planificateur n'y touche pas.
      const early = await asRequest(() => runDueCampaigns(new Date()));
      expect(early.find(r => r.campaignId === campaign.id)).toBeUndefined();
      expect(sent).toHaveLength(0);

      const later = await asRequest(() => runDueCampaigns(new Date(Date.now() + 2 * 3600e3)));
      expect(later.find(r => r.campaignId === campaign.id)?.result?.envoye).toBe(1);
      const after = await asRequest(() => getCampaign(campaign.id));
      expect(after.campaign.status).toBe('terminee');
      expect(after.campaign.nextRunAt).toBeNull();
      // Idempotence : une campagne terminée n'est plus relancée.
      const again = await asRequest(() => runDueCampaigns(new Date(Date.now() + 3 * 3600e3)));
      expect(again.find(r => r.campaignId === campaign.id)).toBeUndefined();
      expect(sent).toHaveLength(1);
    }
  );

  it.skipIf(!reachable)('récurrente : reste planifiée avec une nouvelle échéance', async () => {
    const c = await mkClient('Recur', '+221770000030');
    const slot = new Date(Date.now() + 3600e3);
    const campaign = await asRequest(() =>
      createCampaign(
        userId,
        base({
          name: 'Hebdo',
          recurrence: 'hebdomadaire',
          audience: { segment: 'liste', clientIds: [c] },
          scheduledAt: slot,
        })
      )
    );
    await asRequest(() => scheduleCampaign(campaign.id));
    const now = new Date(Date.now() + 2 * 3600e3);
    await asRequest(() => runDueCampaigns(now));
    const after = await asRequest(() => getCampaign(campaign.id));
    expect(after.campaign.status).toBe('active');
    expect(after.campaign.nextRunAt?.getTime()).toBe(slot.getTime() + 7 * 86400e3);
  });

  it.skipIf(!reachable)(
    'annule, refuse la modification d’une campagne close, supprime',
    async () => {
      const campaign = await asRequest(() => createCampaign(userId, base({ name: 'À annuler' })));
      const cancelled = await asRequest(() => cancelCampaign(campaign.id));
      expect(cancelled.status).toBe('annulee');
      await expect(asRequest(() => updateCampaign(campaign.id, base()))).rejects.toMatchObject({
        status: 409,
      });
      await expect(asRequest(() => runCampaign(campaign.id))).rejects.toMatchObject({
        status: 409,
      });
      await asRequest(() => deleteCampaign(campaign.id));
      await expect(asRequest(() => getCampaign(campaign.id))).rejects.toMatchObject({
        status: 404,
      });
      const list = await asRequest(() => listCampaigns());
      expect(list.find(c => c.id === campaign.id)).toBeUndefined();
    }
  );

  it.skipIf(!reachable)('refuse un modèle inconnu', async () => {
    await expect(
      asRequest(() =>
        createCampaign(userId, base({ templateCode: 'inexistant', messageBody: null }))
      )
    ).rejects.toMatchObject({ status: 400 });
  });
});
