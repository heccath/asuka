// Tests d'intégration — gestion des utilisateurs par le super admin
// (Phase E3, migration 0019, RG-2/RG-3) :
//   1. listPlatformUsers : tous les utilisateurs, tous tenants ;
//   2. createPlatformUser : compte support créé (rôle plateforme) ;
//   3. disablePlatformUser : désactivation définitive + sessions révoquées ;
//   4. désactiver un DG est permis au super admin (le « droit de supprimer le
//      directeur ») ;
//   5. interdiction de se désactiver soi-même (RG-3) ;
//   6. motif vide refusé (RG-2) ;
//   7. un utilisateur non plateforme est refusé (42501 → 403).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';

import { PlatformError } from './onboarding.js';
import { createPlatformUser, disablePlatformUser, listPlatformUsers } from './users.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let superAdminId: string;
let systemId: string;
let normalUserId: string;
let dgUserId: string;
let supportId: string | null = null;
let tenantId: string | null = null;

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

  // Purge idempotente des restes d'un run interrompu.
  await admin.query(
    "DELETE FROM users WHERE email IN ('pf-users@test.test', 'system-users@test.test', 'normal@test.test', 'dg-users@test.test', 'support-new@test.test')"
  );
  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPFU'");
  for (const s of stale.rows) {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM users WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM roles WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM structures WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM tenants WHERE id = $1', [s.id]);
  }

  // Super admin plateforme.
  const pf = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES (NULL, NULL, 'plateforme', 'pf-users@test.test', $1, 'actif') RETURNING id`,
    [await hashPassword('Asuka2026!Pf')]
  );
  superAdminId = pf.rows[0].id;
  await admin.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE tenant_id IS NULL AND code = 'super_admin'`,
    [superAdminId]
  );

  // Compte system (0035) : rôle racine seedé en prod — ne doit pas pouvoir
  // être désactivé.
  const sys = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES (NULL, NULL, 'plateforme', 'system-users@test.test', $1, 'actif') RETURNING id`,
    [await hashPassword('Asuka2026!System')]
  );
  systemId = sys.rows[0].id;
  await admin.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE tenant_id IS NULL AND code = 'system'`,
    [systemId]
  );

  // Utilisateur non plateforme (sera refusé).
  const nu = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES (NULL, NULL, 'operateur', 'normal@test.test', $1, 'actif') RETURNING id`,
    [await hashPassword('Asuka2026!Normal')]
  );
  normalUserId = nu.rows[0].id;

  // Tenant + DG (le « directeur » à pouvoir désactiver).
  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTPFU', 'Tenant Users', 'SN', 'XOF', 'actif') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const st = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone) VALUES ($1, 'siege', 'Siège TESTPFU', 'Dakar') RETURNING id`,
    [tenantId]
  );
  const dg = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'dg-users@test.test', $3, 'actif') RETURNING id`,
    [tenantId, st.rows[0].id, await hashPassword('Asuka2026!Dg')]
  );
  dgUserId = dg.rows[0].id;
  const role = await admin.query<{ id: string }>(
    `INSERT INTO roles (tenant_id, code, name) VALUES ($1, 'dg', 'Directeur général') RETURNING id`,
    [tenantId]
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
    dgUserId,
    role.rows[0].id,
  ]);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    if (tenantId) {
      await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM roles WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM structures WHERE tenant_id = $1', [tenantId]);
      await admin.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
    }
    if (supportId) {
      await admin.query('DELETE FROM audit_log WHERE user_id = $1', [supportId]);
      await admin.query('DELETE FROM users WHERE id = $1', [supportId]);
    }
    await admin.query('DELETE FROM audit_log WHERE user_id IN ($1, $2, $3)', [
      superAdminId,
      normalUserId,
      dgUserId,
    ]);
    await admin.query('DELETE FROM users WHERE id IN ($1, $2, $3)', [
      superAdminId,
      normalUserId,
      dgUserId,
    ]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('utilisateurs plateforme (Phase E3)', () => {
  it.skipIf(!reachable)('liste tous les utilisateurs, tous tenants', async () => {
    let users!: Awaited<ReturnType<typeof listPlatformUsers>>;
    await asRequest({ userId: superAdminId }, async () => {
      users = await listPlatformUsers(superAdminId);
    });
    const emails = users.map(u => u.email);
    expect(emails).toContain('dg-users@test.test');
    expect(emails).toContain('pf-users@test.test');
    const dg = users.find(u => u.email === 'dg-users@test.test');
    expect(dg?.tenantCode).toBe('TESTPFU');
    expect(dg?.roleCodes).toContain('dg');
  });

  it.skipIf(!reachable)('crée un compte plateforme support (rôle plateforme)', async () => {
    await asRequest({ userId: superAdminId }, async () => {
      supportId = await createPlatformUser(superAdminId, {
        email: 'support-new@test.test',
        password: 'Asuka2026!Support',
        roleCode: 'support',
        firstName: 'Support',
        lastName: 'Nouveau',
      });
    });
    expect(supportId).toBeTruthy();
    let users!: Awaited<ReturnType<typeof listPlatformUsers>>;
    await asRequest({ userId: superAdminId }, async () => {
      users = await listPlatformUsers(superAdminId);
    });
    const support = users.find(u => u.email === 'support-new@test.test');
    expect(support).toBeTruthy();
    expect(support?.level).toBe('plateforme');
    expect(support?.roleCodes).toContain('support');
  });

  it.skipIf(!reachable)('désactive un DG (motif obligatoire) + sessions révoquées', async () => {
    // Session active avant désactivation.
    await admin.query(
      `INSERT INTO user_sessions (user_id, token_jti, expires_at) VALUES ($1, 'jti-test-dg', now() + interval '1 hour')`,
      [dgUserId]
    );
    await asRequest({ userId: superAdminId }, async () => {
      await disablePlatformUser(superAdminId, dgUserId, 'Départ du directeur — remplacé.');
    });
    const row = await admin.query<{ status: string }>(`SELECT status FROM users WHERE id = $1`, [
      dgUserId,
    ]);
    expect(row.rows[0].status).toBe('desactive');
    const sessions = await admin.query(`SELECT id FROM user_sessions WHERE user_id = $1`, [
      dgUserId,
    ]);
    expect(sessions.rowCount).toBe(0);
  });

  it.skipIf(!reachable)('refuse de se désactiver soi-même (RG-3)', async () => {
    await expect(
      asRequest({ userId: superAdminId }, async () => {
        await disablePlatformUser(superAdminId, superAdminId, 'Test auto-suppression.');
      })
    ).rejects.toThrow(/propre compte/);
  });

  it.skipIf(!reachable)('refuse un motif vide (RG-2)', async () => {
    await expect(
      asRequest({ userId: superAdminId }, async () => {
        await disablePlatformUser(superAdminId, normalUserId, '   ');
      })
    ).rejects.toThrow(/Motif de désactivation obligatoire/);
  });

  it.skipIf(!reachable)('refuse un utilisateur non plateforme (42501 → 403)', async () => {
    await expect(
      asRequest({ userId: normalUserId }, async () => {
        await listPlatformUsers(normalUserId);
      })
    ).rejects.toBeInstanceOf(PlatformError);
  });

  it.skipIf(!reachable)('le compte system est reconnu comme super admin (0035)', async () => {
    // Le rôle system (racine seedé en prod) a les droits plateforme complets.
    let users!: Awaited<ReturnType<typeof listPlatformUsers>>;
    await asRequest({ userId: systemId }, async () => {
      users = await listPlatformUsers(systemId);
    });
    const emails = users.map(u => u.email);
    expect(emails).toContain('dg-users@test.test');
  });

  it.skipIf(!reachable)('le compte system ne peut pas être désactivé (0035)', async () => {
    // Personne ne peut désactiver le compte racine — même pas un super admin.
    await expect(
      asRequest({ userId: superAdminId }, async () => {
        await disablePlatformUser(superAdminId, systemId, 'Tentative sur le compte racine.');
      })
    ).rejects.toThrow(/compte system/);
    const row = await admin.query<{ status: string }>(`SELECT status FROM users WHERE id = $1`, [
      systemId,
    ]);
    expect(row.rows[0].status).toBe('actif');
  });
});
