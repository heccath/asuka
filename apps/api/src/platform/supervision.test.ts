// Tests d'intégration Supervision & support (SP20 — US-P-25/26, SP20-T3).
// S'exécutent sur la base locale asuka.
// Scénario : super admin plateforme + support plateforme + utilisateur lambda.
// Vérifie :
//  1. supervision() : KPI par tenant (compteurs), jamais de données clients ;
//  2. tenantHealth() : santé d'un tenant (compteurs, jobs, sync, sessions) ;
//  3. openSupportSession : session temporaire tracée (US-P-26) ;
//  4. closeSupportSession : clôture ;
//  5. listSupportSessions : historique ;
//  6. un utilisateur non-plateforme est refusé (403).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';

import { createTenant } from './onboarding.js';
import {
  closeSupportSession,
  listSupportSessions,
  openSupportSession,
  supervision,
  tenantHealth,
  type SupportSession,
} from './supervision.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let superAdminId: string;
let supportId: string;
let normalUserId: string;
let createdTenantId: string;

async function asPlatform(userId: string, fn: () => Promise<void>): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

async function cleanupTenant(tenantId: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM support_sessions WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM user_roles ur USING users u WHERE ur.user_id = u.id AND u.tenant_id = $1::uuid`,
    [tenantId]
  );
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(
    `DELETE FROM role_permissions rp USING roles r WHERE rp.role_id = r.id AND r.tenant_id = $1::uuid`,
    [tenantId]
  );
  await admin.query(`DELETE FROM roles WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM products WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM tenant_wizard_steps WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM tenant_feature_flags WHERE tenant_id = $1::uuid`, [tenantId]);
  // Plan comptable + compte bancaire (migration 0048 : provisionnés à l'onboarding).
  await admin.query(`DELETE FROM bank_accounts WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM chart_accounts WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [tenantId]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [tenantId]);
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

  // Purge des restes éventuels.
  const stale = await admin.query<{ id: string }>(`SELECT id FROM tenants WHERE code = 'TESTSUP'`);
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }
  // Purge de l'audit des users plateforme (FK audit_log.user_id) avant suppression.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(
    `DELETE FROM audit_log WHERE user_id IN (
       SELECT id FROM users WHERE email IN ('sup-pf@test.test', 'sup-ok@test.test', 'sup-user@test.test')
     )`
  );
  await admin.query(
    `DELETE FROM users WHERE email IN ('sup-pf@test.test', 'sup-ok@test.test', 'sup-user@test.test')`
  );

  // Super admin plateforme (rôle tenant NULL super_admin).
  const pf = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
     VALUES (NULL, NULL, 'plateforme', 'sup-pf@test.test', '+221700000041', $1, 'actif')
     RETURNING id`,
    [await hashPassword('Asuka2026!Plateforme')]
  );
  superAdminId = pf.rows[0].id;
  const pfRole = await admin.query<{ id: string }>(
    `SELECT id FROM roles WHERE tenant_id IS NULL AND code = 'super_admin' LIMIT 1`
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
    superAdminId,
    pfRole.rows[0].id,
  ]);

  // Support technique plateforme (rôle template « support » — migration 0017).
  const sp = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
     VALUES (NULL, NULL, 'plateforme', 'sup-ok@test.test', '+221700000042', $1, 'actif')
     RETURNING id`,
    [await hashPassword('Asuka2026!Support')]
  );
  supportId = sp.rows[0].id;
  const supportRole = await admin.query<{ id: string }>(
    `SELECT id FROM roles WHERE tenant_id IS NULL AND code = 'support' LIMIT 1`
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
    supportId,
    supportRole.rows[0].id,
  ]);

  // Tenant créé via le parcours complet (super admin) — sert de cible.
  await asPlatform(superAdminId, async () => {
    const created = await createTenant(superAdminId, {
      code: 'TESTSUP',
      name: 'Tenant Supervision',
      country: 'SN',
      currency: 'XOF',
      adminEmail: 'sup-admin@test.test',
      adminPassword: 'Asuka2026!Admin',
      config: {},
    });
    createdTenantId = created.tenant_id;
  });

  // Utilisateur opérateur (tenant TESTSUP) — ne doit pas accéder à la console.
  const demoUser = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
     VALUES ($1, NULL, 'operateur', 'sup-user@test.test', '+221700000043', $2, 'actif')
     RETURNING id`,
    [createdTenantId, await hashPassword('Asuka2026!Operateur')]
  );
  normalUserId = demoUser.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    if (createdTenantId) {
      await cleanupTenant(createdTenantId);
    }
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('supervision plateforme (US-P-25)', () => {
  it('liste les opérateurs avec KPI (compteurs, pas de données clients)', async () => {
    if (!reachable) return;
    let rows!: Awaited<ReturnType<typeof supervision>>;
    await asPlatform(superAdminId, async () => {
      rows = await supervision(superAdminId);
    });
    const mine = rows.find(r => r.code === 'TESTSUP');
    expect(mine).toBeDefined();
    expect(mine?.status).toBe('essai');
    expect(typeof mine?.wizard_done).toBe('number');
    expect(typeof mine?.clients).toBe('number');
    expect(typeof mine?.impaye_facturation).toBe('number');
    // Jamais de données métier : aucun champ client dans la réponse.
    expect(JSON.stringify(rows)).not.toContain('last_name');
    expect(JSON.stringify(rows)).not.toContain('Client Secret');
  });

  it('un utilisateur opérateur ne peut pas accéder à la supervision (403)', async () => {
    if (!reachable) return;
    await expect(
      asPlatform(normalUserId, async () => {
        await supervision(normalUserId);
      })
    ).rejects.toThrow(/requis|forbidden|42501/i);
  });

  it("santé détaillée d'un tenant (SP20-T3)", async () => {
    if (!reachable) return;
    let health!: Awaited<ReturnType<typeof tenantHealth>>;
    await asPlatform(superAdminId, async () => {
      health = await tenantHealth(superAdminId, createdTenantId);
    });
    expect(health.code).toBe('TESTSUP');
    expect(typeof health.sync_en_attente).toBe('number');
    expect(Array.isArray(health.jobs_import_recents)).toBe(true);
    expect(typeof health.sessions_support_actives).toBe('number');
  });
});

describe('sessions support tracées (US-P-26)', () => {
  it('le support ouvre une session temporaire pour le tenant', async () => {
    if (!reachable) return;
    let session!: SupportSession;
    await asPlatform(supportId, async () => {
      session = await openSupportSession(supportId, {
        tenantId: createdTenantId,
        reason: 'Assistance configuration caisse (ticket #42)',
        durationMinutes: 60,
      });
    });
    expect(session.status).toBe('active');
    expect(session.tenant_code).toBe('TESTSUP');
    expect(session.opened_by_email).toBe('sup-ok@test.test');
    expect(new Date(session.expires_at).getTime()).toBeGreaterThan(
      new Date(session.opened_at).getTime()
    );

    // Tracée dans l'audit (action support.session_opened).
    const audit = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'support.session_opened' AND entity_type = 'support_sessions'
         AND after->>'tenant_id' = $1`,
      [createdTenantId]
    );
    expect(audit.rows[0].n).toBe(1);
  });

  it('durée invalide refusée', async () => {
    if (!reachable) return;
    await expect(
      asPlatform(supportId, async () => {
        await openSupportSession(supportId, {
          tenantId: createdTenantId,
          reason: 'Test durée trop courte',
          durationMinutes: 2,
        });
      })
    ).rejects.toThrow(/5 à 240/i);
  });

  it('motif trop court refusé', async () => {
    if (!reachable) return;
    await expect(
      asPlatform(supportId, async () => {
        await openSupportSession(supportId, {
          tenantId: createdTenantId,
          reason: 'court',
        });
      })
    ).rejects.toThrow(/Motif/i);
  });

  it("l'opérateur ne peut pas ouvrir de session (403)", async () => {
    if (!reachable) return;
    await expect(
      asPlatform(normalUserId, async () => {
        await openSupportSession(normalUserId, {
          tenantId: createdTenantId,
          reason: 'Tentative non autorisée',
        });
      })
    ).rejects.toThrow(/requis|forbidden|42501/i);
  });

  it('clôture la session puis la liste (historique)', async () => {
    if (!reachable) return;
    let session!: SupportSession;
    await asPlatform(supportId, async () => {
      session = await openSupportSession(supportId, {
        tenantId: createdTenantId,
        reason: 'Suivi résolution ticket #42',
      });
    });
    let closed!: SupportSession;
    await asPlatform(superAdminId, async () => {
      closed = await closeSupportSession(superAdminId, session.id);
    });
    expect(closed.status).toBe('cloturee');
    expect(closed.closed_at).toBeTruthy();

    let all!: Awaited<ReturnType<typeof listSupportSessions>>;
    await asPlatform(superAdminId, async () => {
      all = await listSupportSessions(superAdminId);
    });
    expect(all.some(s => s.id === session.id && s.status_effectif === 'cloturee')).toBe(true);
  });

  it('clôturer une session déjà fermée → erreur', async () => {
    if (!reachable) return;
    let session!: SupportSession;
    await asPlatform(supportId, async () => {
      session = await openSupportSession(supportId, {
        tenantId: createdTenantId,
        reason: 'Fermeture déjà effectuée',
      });
      await closeSupportSession(supportId, session.id);
    });
    await expect(
      asPlatform(superAdminId, async () => {
        await closeSupportSession(superAdminId, session.id);
      })
    ).rejects.toThrow(/introuvable/i);
  });
});

describe('audit de sécurité des privilèges (SP20-T3)', () => {
  // La table support_sessions doit rester HORS d'atteinte directe pour asuka_app
  // (accès uniquement via les fonctions SECURITY DEFINER). Le test protège contre
  // une régression du ALTER DEFAULT PRIVILEGES global (0002) qui accorderait
  // automatiquement tous les droits à asuka_app sur les nouvelles tables.
  it('support_sessions : aucun privilège direct pour asuka_app', async () => {
    if (!reachable) return;
    // Vérification ACV (authorization catalog view) : aucun GRANT direct ni
    // par appartenance de rôle — couvre aussi le cas où asuka_app deviendrait
    // owner ou membre d'un rôle possédant des droits sur la table.
    const privs = await admin.query<{
      sel: boolean;
      ins: boolean;
      upd: boolean;
      del: boolean;
    }>(
      `SELECT
         has_table_privilege('asuka_app', 'support_sessions', 'SELECT') AS sel,
         has_table_privilege('asuka_app', 'support_sessions', 'INSERT') AS ins,
         has_table_privilege('asuka_app', 'support_sessions', 'UPDATE') AS upd,
         has_table_privilege('asuka_app', 'support_sessions', 'DELETE') AS del`
    );
    expect(privs.rows[0]).toEqual({ sel: false, ins: false, upd: false, del: false });

    // Preuve fonctionnelle : un accès direct SELECT via le rôle applicatif échoue.
    const app = new Client({ connectionString: APP_URL });
    await app.connect();
    await expect(app.query('SELECT count(*) FROM support_sessions')).rejects.toThrow(
      /droit refusé|permission denied/i
    );
    await app.end();
  });

  it('audit_log : aucune écriture directe autorisée (immuabilité)', async () => {
    if (!reachable) return;
    const app = new Client({ connectionString: APP_URL });
    await app.connect();
    await expect(
      app.query("DELETE FROM audit_log WHERE id = '00000000-0000-0000-0000-000000000000'")
    ).rejects.toThrow();
    await expect(
      app.query(
        "UPDATE audit_log SET action = 'tampered' WHERE id = '00000000-0000-0000-0000-000000000000'"
      )
    ).rejects.toThrow();
    await app.end();
  });
});
