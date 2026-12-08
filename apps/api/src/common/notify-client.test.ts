// Tests d'intégration — préférence de canal de notification client (phase 7,
// critère de sortie « notifications SMS ou e-mail selon les préférences »).
// Avant cette phase, aucune préférence n'existait : le canal était toujours
// imposé par l'appelant.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import { createStructureRow, operatorId, resetBusinessData } from '../db/operator-fixtures.js';
import {
  setNotificationSender,
  type NotificationMessage,
  type NotificationSender,
} from '../notifications/service.js';

import { notifyClient } from './notify-client.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let reachable = true;
let structureId: string;

const sent: NotificationMessage[] = [];
const capturingSender: NotificationSender = {
  send(message) {
    sent.push(message);
    return Promise.resolve({ providerRef: 'ref-test' });
  },
};

async function asRequest<T>(fn: () => Promise<T>): Promise<T> {
  const { Pool } = await import('pg');
  const appPool = new Pool({ connectionString: APP_URL, max: 1 });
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
    await appPool.end();
  }
}

async function mkClient(
  phone: string | null,
  email: string | null,
  channel: string
): Promise<string> {
  const r = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, first_name, last_name, phone, email, kyc_status, status, notification_channel)
     VALUES ($1, 'Test', 'NotifPref', $2, $3, 'valide', 'client', $4) RETURNING id`,
    [structureId, phone, email, channel]
  );
  return r.rows[0].id;
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  structureId = await createStructureRow(admin, 'Siège NotifPref', 'siege', undefined, 'Dakar');
  setNotificationSender(capturingSender);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
  } finally {
    await admin.end();
  }
});

describe('notifyClient — préférence de canal (phase 7)', () => {
  it.skipIf(!reachable)('canal sms : envoie uniquement par SMS', async () => {
    sent.length = 0;
    const clientId = await mkClient('+221770001001', 'sms-pref@test.test', 'sms');
    await asRequest(() => notifyClient(clientId, 'Message test SMS'));
    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe('sms');
    expect(sent[0].recipient).toBe('+221770001001');
  });

  it.skipIf(!reachable)('canal email : envoie uniquement par e-mail', async () => {
    sent.length = 0;
    const clientId = await mkClient('+221770001002', 'email-pref@test.test', 'email');
    await asRequest(() => notifyClient(clientId, 'Message test e-mail'));
    expect(sent).toHaveLength(1);
    expect(sent[0].channel).toBe('email');
    expect(sent[0].recipient).toBe('email-pref@test.test');
  });

  it.skipIf(!reachable)('canal les_deux : envoie par SMS et e-mail', async () => {
    sent.length = 0;
    const clientId = await mkClient('+221770001003', 'both-pref@test.test', 'les_deux');
    await asRequest(() => notifyClient(clientId, 'Message test double canal'));
    expect(sent).toHaveLength(2);
    expect(sent.map(m => m.channel).sort()).toEqual(['email', 'sms']);
  });

  it.skipIf(!reachable)(
    'contact manquant pour le canal choisi : ne lève pas, n’envoie rien',
    async () => {
      sent.length = 0;
      const clientId = await mkClient(null, null, 'sms');
      await expect(
        asRequest(() => notifyClient(clientId, 'Message test sans contact'))
      ).resolves.toBeUndefined();
      expect(sent).toHaveLength(0);
    }
  );
});
