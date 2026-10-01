// Tests d'intégration SP2-T3/T4 (migrations 0007, seeds 0004) :
//  1. user_roles + app_user_permissions : rattachement user→rôle, permissions
//     effectives, héritage de rôle (parent_id) ;
//  2. moteur de notifications : template + rendu de variables, envoi tracé
//     (notifications + notification_deliveries + audit), via getDb() scopé.
import { sql } from 'drizzle-orm';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  sendNotification,
  setNotificationSender,
  type NotificationSender,
} from '../notifications/service.js';

import { getDb, requestContext } from './context.js';
import {
  createTestRole,
  createUser,
  operatorId,
  purgeTestRoles,
  resetBusinessData,
} from './operator-fixtures.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let siegeId: string;
let userAId: string;

class CapturingNotificationSender implements NotificationSender {
  sent: { channel: string; recipient: string; body: string }[] = [];

  send(msg: { channel: string; recipient: string; body: string }) {
    this.sent.push(msg);
    return Promise.resolve({ providerRef: `test-${this.sent.length}` });
  }
}

const sender = new CapturingNotificationSender();

async function asRequest(
  ctx: { structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  if (ctx.structureId) {
    await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  }
  if (ctx.userId) {
    await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  }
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

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)
  setNotificationSender(sender);

  // Opérateur unique (ADR-007).
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await purgeTestRoles(admin, ['jrole_notifs', 'jrole_enfant_notifs']);

  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (type, name) VALUES ('siege', 'Siège J') RETURNING id`
  );
  siegeId = s.rows[0].id;
  userAId = await createUser(admin, 'j@testj.test', 'hash', siegeId);

  // Rôle + permissions de test (le catalogue RBAC du seed 0007 est préservé
  // par le reset ; ce rôle-ci est propre au fichier).
  //
  // ⚠️ Le rattachement user→rôle est fait par le TEST « rattacher un rôle »,
  // pas ici : le premier test vérifie justement qu'un utilisateur SANS rôle
  // n'a aucune permission. Attacher le rôle dès le beforeAll le ferait
  // échouer.
  await createTestRole(admin, 'jrole_notifs', 'Rôle J', {
    isTemplate: true,
    permissions: [
      { module: 'clients', action: 'lire' },
      { module: 'clients', action: 'creer' },
      { module: 'caisse', action: 'lire' },
      { module: 'notifications', action: 'envoyer' },
    ],
  });
  // Rôle enfant : hérite des permissions de son parent (app_user_permissions
  // suit la hiérarchie role.parent_id).
  const roleB = await createTestRole(admin, 'jrole_enfant_notifs', 'Rôle enfant J', {
    isTemplate: true,
    permissions: [{ module: 'reporting', action: 'lire' }],
  });
  await admin.query('UPDATE roles SET parent_id = $1::uuid WHERE id = $2::uuid', [
    (await admin.query<{ id: string }>(`SELECT id FROM roles WHERE code = 'jrole_notifs'`)).rows[0]
      .id,
    roleB,
  ]);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
    // Les rôles de test sont un référentiel préservé par le reset : on les
    // purge explicitement (createTestRole les recrée au prochain run).
    await purgeTestRoles(admin, ['jrole_notifs', 'jrole_enfant_notifs']);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('RBAC user_roles (SP2-T3 — migration 0007)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('app_user_permissions sans rôle rattaché → aucune permission', async () => {
    if (!reachable) return;
    const db = getDb();
    const rows = await db.execute<Record<string, unknown>>(
      sql`SELECT module, action FROM app_user_permissions(${userAId}::uuid)`
    );
    expect(rows.rows).toHaveLength(0);
  });

  it('rattacher un rôle → permissions effectives + héritage (parent_id)', async () => {
    if (!reachable) return;
    await admin.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1::uuid, id FROM roles WHERE code = 'jrole_enfant_notifs'`,
      [userAId]
    );
    const db = getDb();
    const rows = await db.execute<Record<string, unknown>>(
      sql`SELECT module, action FROM app_user_permissions(${userAId}::uuid) ORDER BY module`
    );
    const perms = rows.rows.map(r => `${String(r.module)}.${String(r.action)}`);
    // rôle direct + permissions héritées du parent
    expect(perms).toContain('reporting.lire');
    expect(perms).toContain('clients.lire');
    expect(perms).toContain('clients.creer');
    expect(perms).toContain('caisse.lire');
    expect(perms).toContain('notifications.envoyer');
  });

  it('user_roles est scopé RLS (visible dans le tenant, invisible ailleurs)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: siegeId, userId: userAId }, async () => {
      const db = getDb();
      const rows = await db.execute<Record<string, unknown>>(
        sql`SELECT count(*)::int AS n FROM user_roles`
      );
      // La RLS s'applique via le parent users : l'utilisateur J voit sa liaison
      expect(Number(rows.rows[0]?.n ?? 0)).toBeGreaterThanOrEqual(1);
    });
  });
});

describe('Moteur de notifications (SP2-T4 — seeds 0004)', () => {
  it('rend un template avec variables {nom}, {montant}, {date}', async () => {
    if (!reachable) return;
    // Template de test créé en admin (comme le seed 0004)
    await admin.query(
      `INSERT INTO notification_templates (code, channel, body, variables)
       VALUES ('test_relance', 'sms', 'Bonjour {nom}, echeance {montant} FCFA le {date}.', ARRAY['nom','montant','date'])`
    );
    // Lecture scopée RLS (même patron que la route GET /notifications)
    await asRequest({ structureId: siegeId, userId: userAId }, async () => {
      const db = getDb();
      const rows = await db.execute<Record<string, unknown>>(
        sql`SELECT body, variables FROM notification_templates WHERE code = 'test_relance'`
      );
      expect(String(rows.rows[0]?.body ?? '')).toContain('{nom}');
    });
  });

  it('envoie via template, trace notifications + deliveries + audit', async () => {
    if (!reachable) return;
    await asRequest({ structureId: siegeId, userId: userAId }, async () => {
      const result = await sendNotification({
        templateCode: 'test_relance',
        recipientType: 'client',
        recipientId: userAId, // un UUID valide suffit pour le test
        contact: '+221770000000',
        context: { nom: 'Awa', montant: 25000, date: '2026-08-15' },
      });
      expect(result.channel).toBe('sms');
    });
    expect(sender.sent.length).toBeGreaterThan(0);
    const last = sender.sent[sender.sent.length - 1];
    expect(last.body).toBe('Bonjour Awa, echeance 25000 FCFA le 2026-08-15.');

    const notif = await admin.query<{ status: string }>(
      `SELECT status FROM notifications WHERE recipient_type = 'client'`
    );
    expect(notif.rows[0]?.status).toBe('envoyee');

    const delivery = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM notification_deliveries d
       JOIN notifications n ON n.id = d.notification_id
       WHERE d.channel = 'sms'`
    );
    expect(delivery.rows[0].n).toBeGreaterThan(0);

    const audit = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'notifications.send'`
    );
    expect(audit.rows[0].n).toBeGreaterThan(0);
  });

  it('template inconnu → erreur explicite', async () => {
    if (!reachable) return;
    await asRequest({ structureId: siegeId, userId: userAId }, async () => {
      await expect(
        sendNotification({
          templateCode: 'n_existe_pas',
          recipientType: 'client',
          recipientId: userAId,
        })
      ).rejects.toThrow(/introuvable/);
    });
  });
});
