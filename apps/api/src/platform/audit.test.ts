// Journal d'audit plateforme (migration 0020) — le super admin lit le journal
// trans-tenant ; un utilisateur non plateforme est refusé (42501 → 403).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';

import { listPlatformAudit } from './audit.js';
import { PlatformError } from './onboarding.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let superAdminId: string;
let normalUserId: string;

async function asRequest(ctx: { userId: string }, fn: () => Promise<void>): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  await admin.query(
    "DELETE FROM users WHERE email IN ('audit-pf@test.test', 'audit-user@test.test')"
  );

  const pf = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES (NULL, NULL, 'plateforme', 'audit-pf@test.test', $1, 'actif') RETURNING id`,
    [await hashPassword('Asuka2026!Audit')]
  );
  superAdminId = pf.rows[0].id;
  await admin.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE tenant_id IS NULL AND code = 'super_admin'`,
    [superAdminId]
  );

  const nu = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES (NULL, NULL, 'operateur', 'audit-user@test.test', $1, 'actif') RETURNING id`,
    [await hashPassword('Asuka2026!AuditUser')]
  );
  normalUserId = nu.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query('DELETE FROM audit_log WHERE user_id IN ($1, $2)', [
      superAdminId,
      normalUserId,
    ]);
    await admin.query('DELETE FROM users WHERE id IN ($1, $2)', [superAdminId, normalUserId]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('journal d’audit plateforme (0020)', () => {
  it.skipIf(!reachable)('liste les événements pour le super admin', async () => {
    let entries!: Awaited<ReturnType<typeof listPlatformAudit>>;
    await asRequest({ userId: superAdminId }, async () => {
      entries = await listPlatformAudit(superAdminId, undefined, 10);
    });
    expect(Array.isArray(entries)).toBe(true);
  });

  it.skipIf(!reachable)('refuse un utilisateur non plateforme', async () => {
    await expect(
      asRequest({ userId: normalUserId }, async () => {
        await listPlatformAudit(normalUserId, undefined, 10);
      })
    ).rejects.toBeInstanceOf(PlatformError);
  });
});
