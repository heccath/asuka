// Tests d'intégration Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18).
// S'exécutent sur la base locale asuka.
// Scénario : tenant TESTPT, structure siège, opérateur DG.
// Vérifie :
//  1. getPortal : vue opérateur — identité tenant + KPI (US-P-18) ;
//  2. updateBranding : config.branding persistée + tracée (US-P-13) ;
//  3. updateSettings : config.settings persistée (US-P-14) ;
//  4. setFeatureFlag : activation persistée, flag inconnu refusé (US-P-17) ;
//  5. createUser : compte + rôles rattachés, rôle inconnu refusé (US-P-12) ;
//  6. setUserStatus : désactivation, auto-désactivation refusée (US-P-12) ;
//  7. setUserRoles : remplacement des rôles (test direction).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';

import {
  createUser,
  decideUser,
  getPortal,
  listFeatureFlags,
  listPendingUsers,
  setFeatureFlag,
  setUserRoles,
  setUserStatus,
  updateBranding,
  updateSettings,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let structureId: string;
let userId: string;
// Décideur distinct du créateur (double validation BUG-3-002).
let deciderId: string;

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
  // BUG-3-002 : decideUser écrit une notification — purgée avant le tenant.
  await admin.query(
    `DELETE FROM notification_deliveries WHERE notification_id IN (SELECT id FROM notifications WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM notifications WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenant_feature_flags WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM roles WHERE tenant_id = $1::uuid`, [id]);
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPT'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTPT', 'Tenant Portail', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone)
     VALUES ($1, 'siege', 'Siège Portail', 'Dakar') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'portail@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, structureId]
  );
  userId = u.rows[0].id;
  const d = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'decideur@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, structureId]
  );
  deciderId = d.rows[0].id;
  await admin.query(
    `INSERT INTO roles (tenant_id, code, name) VALUES ($1, 'caissier', 'Caissier')`,
    [tenantId]
  );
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

describe('portail self-service (SP18)', () => {
  it.skipIf(!reachable)('fournit la vue opérateur (US-P-18)', async () => {
    let view!: Awaited<ReturnType<typeof getPortal>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      view = await getPortal();
    });
    expect(view.tenant.code).toBe('TESTPT');
    expect(view.tenant.status).toBe('essai');
    expect(view.kpis.users).toBe(2); // admin + décideur (BUG-3-002)
    expect(view.kpis.structures).toBe(1);
    expect(Array.isArray(view.features)).toBe(true);
  });

  it.skipIf(!reachable)('met à jour le branding (US-P-13)', async () => {
    let config!: Record<string, unknown>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      config = await updateBranding(userId, {
        displayName: 'IMF Portail',
        primaryColor: '#0f766e',
      });
    });
    expect((config.branding as Record<string, unknown>).displayName).toBe('IMF Portail');

    const db = await admin.query<{ branding: Record<string, unknown> }>(
      `SELECT config->>'branding' AS branding FROM tenants WHERE id = $1`,
      [tenantId]
    );
    const branding = JSON.parse(db.rows[0].branding as unknown as string) as Record<
      string,
      unknown
    >;
    expect(branding.primaryColor).toBe('#0f766e');
  });

  it.skipIf(!reachable)('met à jour les paramètres (US-P-14)', async () => {
    let config!: Record<string, unknown>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      config = await updateSettings(userId, {
        currencies: ['XOF', 'XAF'],
        languages: ['fr', 'wo'],
      });
    });
    const settings = config.settings as Record<string, unknown>;
    expect(settings.currencies).toEqual(['XOF', 'XAF']);
    expect(settings.languages).toEqual(['fr', 'wo']);
  });

  it.skipIf(!reachable)('active un feature flag (US-P-17)', async () => {
    let flag!: { flagKey: string; enabled: boolean };
    await asRequest({ tenantId, structureId, userId }, async () => {
      flag = await setFeatureFlag(userId, 'tontine', true);
    });
    expect(flag).toEqual({ flagKey: 'tontine', enabled: true });

    const db = await admin.query<{ enabled: boolean }>(
      `SELECT enabled FROM tenant_feature_flags WHERE tenant_id = $1 AND flag_key = 'tontine'`,
      [tenantId]
    );
    expect(db.rows[0].enabled).toBe(true);

    let flags!: Awaited<ReturnType<typeof listFeatureFlags>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      flags = await listFeatureFlags();
    });
    expect(flags.some(f => f.flagKey === 'tontine' && f.enabled)).toBe(true);
  });

  it.skipIf(!reachable)('refuse un feature flag inconnu (US-P-17)', async () => {
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await setFeatureFlag(userId, 'flag_inexistant', true);
      })
    ).rejects.toThrow(/inconnu/);
  });

  it.skipIf(!reachable)('crée un utilisateur avec rôles (US-P-12)', async () => {
    let created!: Awaited<ReturnType<typeof createUser>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      created = await createUser(userId, {
        email: 'caisse2@test.test',
        phone: '+221770000111',
        password: 'MotDePasse123!',
        firstName: 'Caisse',
        lastName: 'Deux',
        structureId,
        roleCodes: ['caissier'],
      });
    });
    // BUG-3-002 : la création démarre en attente d'approbation.
    expect(created.status).toBe('en_attente');
    expect(created.roles).toEqual(['caissier']);

    const link = await admin.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM user_roles ur
       JOIN users u ON u.id = ur.user_id
       WHERE u.email = 'caisse2@test.test'`
    );
    expect(Number(link.rows[0].count)).toBe(1);
  });

  it.skipIf(!reachable)('refuse un rôle inconnu (US-P-12)', async () => {
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await createUser(userId, {
          phone: '+221770000112',
          password: 'MotDePasse123!',
          firstName: 'Inconnu',
          lastName: 'Test',
          structureId,
          roleCodes: ['role_inexistant'],
        });
      })
    ).rejects.toThrow(/Rôle/);
  });

  it.skipIf(!reachable)("liste les comptes en attente d'approbation (BUG-3-002)", async () => {
    let pending!: Awaited<ReturnType<typeof listPendingUsers>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      pending = await listPendingUsers();
    });
    // caisse2 (test précédent) est en attente — au moins ce compte.
    expect(pending.some(u => u.email === 'caisse2@test.test')).toBe(true);
    expect(pending.every(u => u.status === 'en_attente')).toBe(true);
  });

  it.skipIf(!reachable)("refuse l'auto-approbation (double validation, BUG-3-002)", async () => {
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await decideUser(userId, userId, 'actif');
      })
    ).rejects.toThrow(/propre compte/);
  });

  it.skipIf(!reachable)('refuse la décision par le créateur du compte (BUG-3-002)', async () => {
    let targetId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      targetId = (
        await createUser(userId, {
          email: 'createur@test.test',
          phone: '+221770000117',
          password: 'MotDePasse123!',
          firstName: 'Createur',
          lastName: 'Test',
          structureId,
          roleCodes: ['caissier'],
        })
      ).id;
    });
    // Le créateur (userId) tente d'approuver son propre recrutement → 403.
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await decideUser(userId, targetId, 'actif');
      })
    ).rejects.toThrow(/créateur/);
  });

  it.skipIf(!reachable)('approuve un compte en attente (BUG-3-002)', async () => {
    let targetId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      targetId = (
        await createUser(userId, {
          email: 'approuve@test.test',
          phone: '+221770000115',
          password: 'MotDePasse123!',
          firstName: 'Approuve',
          lastName: 'Test',
          structureId,
          roleCodes: ['caissier'],
        })
      ).id;
    });

    // Décision par le décideur distinct du créateur.
    let decided!: Awaited<ReturnType<typeof decideUser>>;
    await asRequest({ tenantId, structureId, userId: deciderId }, async () => {
      decided = await decideUser(deciderId, targetId, 'actif');
    });
    expect(decided.status).toBe('actif');

    // Double décision refusée (409).
    await expect(
      asRequest({ tenantId, structureId, userId: deciderId }, async () => {
        await decideUser(deciderId, targetId, 'actif');
      })
    ).rejects.toThrow(/pas en attente/);
  });

  it.skipIf(!reachable)('refuse un compte avec motif obligatoire (BUG-3-002)', async () => {
    let targetId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      targetId = (
        await createUser(userId, {
          email: 'refuse@test.test',
          phone: '+221770000116',
          password: 'MotDePasse123!',
          firstName: 'Refuse',
          lastName: 'Test',
          structureId,
          roleCodes: ['caissier'],
        })
      ).id;
    });

    // Sans motif → 400 (décision par le décideur, pas le créateur).
    await expect(
      asRequest({ tenantId, structureId, userId: deciderId }, async () => {
        await decideUser(deciderId, targetId, 'refusee');
      })
    ).rejects.toThrow(/Motif/);

    // Avec motif → refusee + motif persisté (décision par le décideur).
    let decided!: Awaited<ReturnType<typeof decideUser>>;
    await asRequest({ tenantId, structureId, userId: deciderId }, async () => {
      decided = await decideUser(deciderId, targetId, 'refusee', 'Doublon suspecté');
    });
    expect(decided.status).toBe('refusee');
    const stored = await admin.query<{ status_motif: string | null }>(
      `SELECT status_motif FROM users WHERE id = $1::uuid`,
      [targetId]
    );
    expect(stored.rows[0].status_motif).toBe('Doublon suspecté');
  });

  it.skipIf(!reachable)(
    'désactive un utilisateur mais refuse l’auto-désactivation (US-P-12)',
    async () => {
      // Auto-suffisant : crée sa propre cible (la suite tourne en parallèle,
      // dépendre de l'utilisateur du test précédent rendait ce test flaky).
      let targetId!: string;
      await asRequest({ tenantId, structureId, userId }, async () => {
        targetId = (
          await createUser(userId, {
            email: 'caisse3@test.test',
            phone: '+221770000113',
            password: 'MotDePasse123!',
            firstName: 'Caisse',
            lastName: 'Trois',
            structureId,
            roleCodes: ['caissier'],
          })
        ).id;
      });

      // BUG-3-002 : le toggle direct est refusé sur un compte en attente (409) —
      // il faut d'abord approuver (par le décideur, pas le créateur).
      await expect(
        asRequest({ tenantId, structureId, userId }, async () => {
          await setUserStatus(userId, targetId, 'desactive');
        })
      ).rejects.toThrow(/attente d'approbation/);

      let status!: string;
      await asRequest({ tenantId, structureId, userId: deciderId }, async () => {
        await decideUser(deciderId, targetId, 'actif');
      });
      await asRequest({ tenantId, structureId, userId }, async () => {
        status = (await setUserStatus(userId, targetId, 'desactive')).status;
      });
      expect(status).toBe('desactive');

      await expect(
        asRequest({ tenantId, structureId, userId }, async () => {
          await setUserStatus(userId, userId, 'desactive');
        })
      ).rejects.toThrow(/propre compte/);
    }
  );

  it.skipIf(!reachable)('change les rôles d’un utilisateur (US-P-12, test direction)', async () => {
    // Rôle agent + utilisateur cible créés pour ce test (la suite tourne en
    // parallèle — pas de dépendance entre tests).
    await admin.query(
      `INSERT INTO roles (tenant_id, code, name) VALUES ($1, 'agent', 'Agent')
       ON CONFLICT (tenant_id, code) DO NOTHING`,
      [tenantId]
    );
    let targetId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      targetId = (
        await createUser(userId, {
          email: 'roles@test.test',
          phone: '+221770000114',
          password: 'MotDePasse123!',
          firstName: 'Roles',
          lastName: 'Test',
          structureId,
          roleCodes: ['caissier'],
        })
      ).id;
    });

    let updated!: Awaited<ReturnType<typeof setUserRoles>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      updated = await setUserRoles(userId, targetId, ['caissier', 'agent']);
    });
    expect(updated.roles).toEqual(['caissier', 'agent']);

    const link = await admin.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM user_roles WHERE user_id = $1::uuid`,
      [targetId]
    );
    expect(Number(link.rows[0].count)).toBe(2);

    // Rôle inconnu refusé ; aucun rôle refusé.
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await setUserRoles(userId, targetId, ['role_inexistant']);
      })
    ).rejects.toThrow(/Rôle/);
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await setUserRoles(userId, targetId, []);
      })
    ).rejects.toThrow(/Au moins un rôle/);
  });
});
