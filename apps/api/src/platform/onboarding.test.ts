// Tests d'intégration Onboarding opérateur (SP16 — migration 0014, US-P-01 → 06).
// S'exécutent sur la base locale asuka.
// Scénario : un super admin plateforme (compte sans tenant, level 'plateforme',
// rôle plateforme super_admin) crée le tenant TESTPF, puis parcourt le wizard.
// Vérifie :
//  1. createTenant : tenant 'essai' + structure siège + 8 profils clonés
//     (US-P-05) + produits standards MCI/EPN/TON (US-P-06) + admin + 10 étapes ;
//  2. code tenant dupliqué → erreur (US-P-01 : création bloquée) ;
//  3. un utilisateur non plateforme ne peut pas créer un tenant (42501) ;
//  4. wizardList : 10 étapes 'a_faire' (US-P-02) ;
//  5. wizardUpsert : étape sauvegardée + reprenable (status fait) (US-P-02/03) ;
//  6. updateTenantStatus : refus si wizard incomplet (US-P-11), puis essai → actif (US-P-09) ;
//  7. getTenant : structures, wizard, produits exposés.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';

import {
  createTenant,
  createTenantProduct,
  createTenantRole,
  createTenantStructure,
  createTenantUser,
  getTenant,
  listTenantProducts,
  listTenantRoles,
  listTenants,
  listTenantUsers,
  updateTenant,
  updateTenantStatus,
  wizardList,
  wizardUpsert,
} from './onboarding.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

/** Les 10 étapes du wizard (US-P-02) — ordre de création côté SQL. */
const WIZARD_STEPS = [
  'identite_localisation',
  'devises_langues',
  'structure_organisationnelle',
  'profils_roles',
  'catalogue_produits',
  'parametres_financiers',
  'integrations',
  'branding',
  'utilisateurs_initiaux',
  'import_donnees',
];

let platformAdminId: string;
let normalUserId: string;

/** Exécute fn dans une transaction type middleware (tenant non posé = compte plateforme). */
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

async function cleanupTenant(tenantId: string): Promise<void> {
  // Cascade sur les FKs ; l'audit (audit_log) n'a pas de FK → purge manuelle
  // avec le mode maintenance (trigger d'immutabilité — 0006).
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
  // Rôles/utilisateurs du tenant (FK user_roles → users → roles → tenants).
  await admin.query(
    `DELETE FROM user_roles ur USING users u WHERE ur.user_id = u.id AND u.tenant_id = $1`,
    [tenantId]
  );
  await admin.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
  await admin.query(
    `DELETE FROM role_permissions rp USING roles r WHERE rp.role_id = r.id AND r.tenant_id = $1`,
    [tenantId]
  );
  await admin.query('DELETE FROM roles WHERE tenant_id = $1', [tenantId]);
  await admin.query('DELETE FROM products WHERE tenant_id = $1', [tenantId]);
  await admin.query('DELETE FROM tenant_wizard_steps WHERE tenant_id = $1', [tenantId]);
  await admin.query('DELETE FROM tenant_feature_flags WHERE tenant_id = $1', [tenantId]);
  // Plan comptable + compte bancaire (migration 0048 : provisionnés à l'onboarding).
  await admin.query('DELETE FROM bank_accounts WHERE tenant_id = $1', [tenantId]);
  await admin.query('DELETE FROM chart_accounts WHERE tenant_id = $1', [tenantId]);
  await admin.query('DELETE FROM structures WHERE tenant_id = $1', [tenantId]);
  await admin.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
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

  // Idempotence : purge des restes d'un run interrompu.
  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }
  // Les users de test ont tenant_id NULL (compte plateforme / hors tenant) :
  // user_roles cascadent (FK ON DELETE CASCADE), users seuls à purger.
  await admin.query("DELETE FROM users WHERE email IN ('pf@test.test', 'user@test.test')");

  // Super admin plateforme : compte sans tenant + rôle plateforme super_admin.
  const pf = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
     VALUES (NULL, NULL, 'plateforme', 'pf@test.test', '+221700000001', $1, 'actif')
     RETURNING id`,
    [await hashPassword('Asuka2026!Plateforme')]
  );
  platformAdminId = pf.rows[0].id;
  await admin.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE tenant_id IS NULL AND code = 'super_admin'`,
    [platformAdminId]
  );

  // Utilisateur tenante classique (doit être refusé pour la création).
  const nu = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
     VALUES (NULL, NULL, 'operateur', 'user@test.test', '+221700000002', $1, 'actif')
     RETURNING id`,
    [await hashPassword('Asuka2026!Operateur')]
  );
  normalUserId = nu.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    if (t.rows[0]) {
      await cleanupTenant(t.rows[0].id);
    }
    await admin.query('DELETE FROM users WHERE id IN ($1, $2)', [platformAdminId, normalUserId]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('onboarding opérateur (SP16)', () => {
  it.skipIf(!reachable)('crée un tenant complet (US-P-01/04/05/06)', async () => {
    let result!: Awaited<ReturnType<typeof createTenant>>;
    await asRequest({ userId: platformAdminId }, async () => {
      result = await createTenant(platformAdminId, {
        code: 'TESTPF',
        name: 'Tenant Plateforme',
        country: 'SN',
        currency: 'XOF',
        adminEmail: 'admin@testpf.imf',
        adminPassword: 'Asuka2026!Admin',
        config: { langs: ['fr'], fuseau: 'Africa/Dakar' },
      });
    });

    expect(result.tenant_id).toBeTruthy();
    expect(result.code).toBe('TESTPF');
    expect(result.roles).toBe(9); // 9 profils pré-configurés (agent, caissier, chef_agence, comite, comptable, dg, recouvrement, risques, super_admin — le rôle plateforme « support » n'est pas cloné, US-P-05)
    expect(result.products).toBe(3); // MCI, EPN, TON (US-P-06)

    const tenant = await admin.query<{
      status: string;
      base_currency: string;
      config: { langs: string[] };
    }>(`SELECT status, base_currency, config FROM tenants WHERE id = $1`, [result.tenant_id]);
    expect(tenant.rows[0].status).toBe('essai');
    expect(tenant.rows[0].base_currency).toBe('XOF');
    expect(tenant.rows[0].config.langs).toEqual(['fr']);

    // Structure siège créée (US-P-04).
    const structs = await admin.query(`SELECT type, name FROM structures WHERE tenant_id = $1`, [
      result.tenant_id,
    ]);
    expect(structs.rows).toEqual([{ type: 'siege', name: 'Siège social' }]);

    // Admin opérateur provisionné + rattaché au rôle super_admin du tenant.
    const adminUser = await admin.query<{ level: string; email: string }>(
      `SELECT u.level, u.email FROM users u WHERE u.id = $1`,
      [result.admin_user_id]
    );
    expect(adminUser.rows[0].level).toBe('operateur');
    expect(adminUser.rows[0].email).toBe('admin@testpf.imf');
    const ur = await admin.query<{ code: string }>(
      `SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id
       WHERE ur.user_id = $1`,
      [result.admin_user_id]
    );
    expect(ur.rows.map(x => x.code)).toContain('super_admin');

    // Feature flags par défaut (config du tenant).
    const flags = await admin.query(
      `SELECT flag_key FROM tenant_feature_flags WHERE tenant_id = $1 AND enabled`,
      [result.tenant_id]
    );
    expect(flags.rows.length).toBeGreaterThanOrEqual(3);
  });

  it.skipIf(!reachable)('bloque un code tenant dupliqué (US-P-01)', async () => {
    await asRequest({ userId: platformAdminId }, async () => {
      await expect(
        createTenant(platformAdminId, {
          code: 'TESTPF',
          name: 'Dupliqué',
          country: 'SN',
          currency: 'XOF',
          adminEmail: 'dup@testpf.imf',
          adminPassword: 'Asuka2026!Admin',
        })
      ).rejects.toThrow(/déjà utilisé/);
    });
  });

  it.skipIf(!reachable)('refuse la création à un non super admin plateforme', async () => {
    await asRequest({ userId: normalUserId }, async () => {
      await expect(
        createTenant(normalUserId, {
          code: 'TESTNO',
          name: 'Refusé',
          country: 'SN',
          currency: 'XOF',
          adminEmail: 'no@testpf.imf',
          adminPassword: 'Asuka2026!Admin',
        })
      ).rejects.toThrow(/super admin plateforme requis/);
    });
  });

  it.skipIf(!reachable)('expose les tenants à la console plateforme', async () => {
    let tenants: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      tenants = await listTenants(platformAdminId);
    });
    const pf = tenants.find(t => (t as { code: string }).code === 'TESTPF');
    expect(pf).toBeTruthy();
    expect((pf as { wizard_total: number }).wizard_total).toBe(10);
  });

  it.skipIf(!reachable)('liste les 10 étapes du wizard (US-P-02)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    let steps: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      steps = await wizardList(platformAdminId, t.rows[0].id);
    });
    expect(steps).toHaveLength(10);
    expect((steps[0] as { step_key: string }).step_key).toBe('identite_localisation');
    expect((steps[0] as { status: string }).status).toBe('a_faire');
  });

  it.skipIf(!reachable)('refuse le wizard cross-tenant (sécurité — appartenance)', async () => {
    // Un opérateur d'un AUTRE tenant, même avec parametrage.configurer, ne doit
    // ni lire ni écrire le wizard de TESTPF (app_platform_wizard_* — 0014).
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    const otherTenant = await admin.query<{ id: string }>(
      `INSERT INTO tenants (code, name, country, base_currency, status)
       VALUES ('TESTPX', 'Autre Tenant', 'SN', 'XOF', 'essai') RETURNING id`
    );
    const otherUser = await admin.query<{ id: string }>(
      `INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
       VALUES ($1, NULL, 'operateur', 'other@test.test', '+221700000003', $2, 'actif')
       RETURNING id`,
      [otherTenant.rows[0].id, await hashPassword('Asuka2026!Operateur')]
    );
    // Rôle dg (matrice : parametrage.configurer) rattaché à l'autre tenant.
    const dgRole = await admin.query<{ id: string }>(
      `INSERT INTO roles (tenant_id, code, name, is_template)
       VALUES ($1, 'dg', 'DG', false) RETURNING id`,
      [otherTenant.rows[0].id]
    );
    await admin.query(
      `INSERT INTO role_permissions (role_id, module, action)
       VALUES ($1, 'parametrage', 'configurer')`,
      [dgRole.rows[0].id]
    );
    await admin.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [
      otherUser.rows[0].id,
      dgRole.rows[0].id,
    ]);

    try {
      // Transactions séparées : une erreur 42501 aborte la transaction courante.
      await asRequest({ userId: otherUser.rows[0].id }, async () => {
        await expect(wizardList(otherUser.rows[0].id, t.rows[0].id)).rejects.toThrow(
          /permission parametrage.configurer requise/
        );
      });
      await asRequest({ userId: otherUser.rows[0].id }, async () => {
        await expect(
          wizardUpsert(otherUser.rows[0].id, t.rows[0].id, 'devises_langues', 'fait')
        ).rejects.toThrow(/permission parametrage.configurer requise/);
      });
    } finally {
      await admin.query('DELETE FROM user_roles WHERE user_id = $1', [otherUser.rows[0].id]);
      await admin.query('DELETE FROM role_permissions WHERE role_id = $1', [dgRole.rows[0].id]);
      await admin.query('DELETE FROM roles WHERE id = $1', [dgRole.rows[0].id]);
      await admin.query('DELETE FROM users WHERE id = $1', [otherUser.rows[0].id]);
      await admin.query('DELETE FROM tenants WHERE id = $1', [otherTenant.rows[0].id]);
    }
  });

  it.skipIf(!reachable)('sauvegarde et reprend une étape (US-P-02/03)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    let step!: { status: string; data: { devises: string[] } };
    await asRequest({ userId: platformAdminId }, async () => {
      step = (await wizardUpsert(platformAdminId, t.rows[0].id, 'devises_langues', 'fait', {
        devises: ['XOF', 'EUR'],
        langues: ['fr'],
      })) as { status: string; data: { devises: string[] } };
    });
    expect(step.status).toBe('fait');
    expect(step.data.devises).toEqual(['XOF', 'EUR']);

    let steps: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      steps = await wizardList(platformAdminId, t.rows[0].id);
    });
    const devises = steps.find(s => (s as { step_key: string }).step_key === 'devises_langues') as {
      status: string;
    };
    expect(devises.status).toBe('fait');
  });

  it.skipIf(!reachable)("refuse l'activation si le wizard est incomplet (US-P-11)", async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    await expect(
      asRequest({ userId: platformAdminId }, async () => {
        await updateTenantStatus(platformAdminId, t.rows[0].id, 'actif');
      })
    ).rejects.toThrow(/wizard incomplet/);

    const db = await admin.query<{ status: string }>('SELECT status FROM tenants WHERE id = $1', [
      t.rows[0].id,
    ]);
    expect(db.rows[0].status).toBe('essai');
  });

  it.skipIf(!reachable)('active le tenant (US-P-09/11)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    // Garde US-P-11 : wizard complet (10 étapes 'fait') avant mise en production.
    await asRequest({ userId: platformAdminId }, async () => {
      for (const step of WIZARD_STEPS) {
        await wizardUpsert(platformAdminId, t.rows[0].id, step, 'fait');
      }
    });
    let updated!: { status: string };
    await asRequest({ userId: platformAdminId }, async () => {
      updated = (await updateTenantStatus(platformAdminId, t.rows[0].id, 'actif')) as {
        status: string;
      };
    });
    expect(updated.status).toBe('actif');

    const db = await admin.query<{ status: string }>('SELECT status FROM tenants WHERE id = $1', [
      t.rows[0].id,
    ]);
    expect(db.rows[0].status).toBe('actif');
  });

  it.skipIf(!reachable)('expose le détail du tenant (structures, wizard, produits)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    let detail!: {
      structures: { type: string }[];
      wizard: { step_key: string }[];
      products: { code: string }[];
    };
    await asRequest({ userId: platformAdminId }, async () => {
      detail = (await getTenant(platformAdminId, t.rows[0].id)) as typeof detail;
    });
    expect(detail.structures[0].type).toBe('siege');
    expect(detail.wizard).toHaveLength(10);
    expect(detail.products.map(p => p.code)).toEqual(['EPN', 'MCI', 'TON']);
  });

  it.skipIf(!reachable)('met à jour la configuration de l’opérateur (0032)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    let updated!: { name: string; country: string; base_currency: string };
    await asRequest({ userId: platformAdminId }, async () => {
      updated = (await updateTenant(platformAdminId, t.rows[0].id, {
        name: 'Tenant Plateforme Renommé',
        country: 'ML',
        currency: 'XOF',
      })) as typeof updated;
    });
    expect(updated.name).toBe('Tenant Plateforme Renommé');
    expect(updated.country).toBe('ML');
    expect(updated.base_currency).toBe('XOF');

    const db = await admin.query<{ name: string; country: string }>(
      'SELECT name, country FROM tenants WHERE id = $1',
      [t.rows[0].id]
    );
    expect(db.rows[0].name).toBe('Tenant Plateforme Renommé');
    expect(db.rows[0].country).toBe('ML');
  });

  it.skipIf(!reachable)('crée et liste les comptes de l’opérateur (0032)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    const struct = await admin.query<{ id: string }>(
      'SELECT id FROM structures WHERE tenant_id = $1 LIMIT 1',
      [t.rows[0].id]
    );
    let created!: { id: string; email: string; roles: string[] };
    await asRequest({ userId: platformAdminId }, async () => {
      created = (await createTenantUser(platformAdminId, t.rows[0].id, {
        structureId: struct.rows[0].id,
        email: 'comptable@testpf.imf',
        password: 'Asuka2026!Comptable',
        firstName: 'Comptable',
        lastName: 'Test',
        roleCodes: ['comptable', 'caissier'],
      })) as typeof created;
    });
    expect(created.email).toBe('comptable@testpf.imf');
    expect(created.roles).toEqual(['caissier', 'comptable']);

    let users: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      users = await listTenantUsers(platformAdminId, t.rows[0].id);
    });
    expect(users.map(u => (u as { email: string }).email)).toContain('comptable@testpf.imf');

    // Email dupliqué dans le même opérateur → 23505.
    await expect(
      asRequest({ userId: platformAdminId }, async () => {
        await createTenantUser(platformAdminId, t.rows[0].id, {
          structureId: struct.rows[0].id,
          email: 'comptable@testpf.imf',
          password: 'Asuka2026!Comptable',
          firstName: 'Comptable',
          lastName: 'Test',
          roleCodes: ['caissier'],
        });
      })
    ).rejects.toThrow(/déjà utilisé/);
  });

  it.skipIf(!reachable)('crée et liste les produits de l’opérateur (0032)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    let created!: {
      id: string;
      code: string;
      params: { montant_min: string };
      fees: Array<{ fee_type: string; mode: string }>;
    };
    await asRequest({ userId: platformAdminId }, async () => {
      created = (await createTenantProduct(platformAdminId, t.rows[0].id, {
        code: 'CRED-EXPR',
        name: 'Crédit express',
        type: 'credit_individuel',
        currency: 'XOF',
        params: { montant_min: '50000', montant_max: '1000000', duree_max: '6' },
        fees: [
          { fee_type: 'dossier', mode: 'pourcentage', value: 0.02, imputation: 'client' },
          { fee_type: 'assurance', mode: 'pourcentage', value: 0.01, imputation: 'client' },
        ],
      })) as typeof created;
    });
    expect(created.code).toBe('CRED-EXPR');
    expect(created.params.montant_min).toBe('50000');
    expect(created.fees.map(f => f.fee_type)).toEqual(['assurance', 'dossier']);

    let products: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      products = await listTenantProducts(platformAdminId, t.rows[0].id);
    });
    const codes = products.map(p => (p as { code: string }).code);
    expect(codes).toContain('CRED-EXPR');
    expect(codes).toContain('MCI');

    // Code produit dupliqué dans le même opérateur → 23505.
    await expect(
      asRequest({ userId: platformAdminId }, async () => {
        await createTenantProduct(platformAdminId, t.rows[0].id, {
          code: 'CRED-EXPR',
          name: 'Doublon',
          type: 'epargne',
          currency: 'XOF',
        });
      })
    ).rejects.toThrow(/déjà utilisé/);
  });

  it.skipIf(!reachable)('refuse config/comptes/produits hors super admin (0032)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    await expect(
      asRequest({ userId: normalUserId }, async () => {
        await updateTenant(normalUserId, t.rows[0].id, {
          name: 'Refusé',
          country: 'SN',
          currency: 'XOF',
        });
      })
    ).rejects.toThrow(/super admin plateforme requis/);
  });

  it.skipIf(!reachable)('liste les profils et crée un rôle personnalisé (0034)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    const tenantId = t.rows[0].id;

    // Liste : les 9 profils provisionnés (clonés des templates 0014).
    let roles: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      roles = await listTenantRoles(platformAdminId, tenantId);
    });
    const codes = roles.map(r => (r as { code: string }).code);
    expect(codes).toContain('dg');
    expect(codes).toContain('caissier');
    expect(codes).toContain('super_admin');

    // Création d'un profil personnalisé avec permissions.
    let created!: {
      code: string;
      name: string;
      permissions: Array<{ module: string; action: string }>;
    };
    await asRequest({ userId: platformAdminId }, async () => {
      created = (await createTenantRole(platformAdminId, tenantId, {
        code: 'audit_interne',
        name: 'Audit interne',
        permissions: [
          { module: 'clients', action: 'lire' },
          { module: 'reporting', action: 'exporter' },
        ],
      })) as typeof created;
    });
    expect(created.code).toBe('audit_interne');
    expect(created.permissions.map(p => p.module)).toEqual(['clients', 'reporting']);

    // Permission hors référentiel → refus.
    await expect(
      asRequest({ userId: platformAdminId }, async () => {
        await createTenantRole(platformAdminId, tenantId, {
          code: 'pirate',
          name: 'Pirate',
          permissions: [{ module: 'hacker', action: 'pirater' }],
        });
      })
    ).rejects.toThrow(/permission inconnue/);

    // Code dupliqué → refus.
    await expect(
      asRequest({ userId: platformAdminId }, async () => {
        await createTenantRole(platformAdminId, tenantId, {
          code: 'audit_interne',
          name: 'Doublon',
        });
      })
    ).rejects.toThrow(/déjà utilisé/);

    // Le profil apparaît dans la liste avec ses permissions.
    roles = [];
    await asRequest({ userId: platformAdminId }, async () => {
      roles = await listTenantRoles(platformAdminId, tenantId);
    });
    const audit = roles.find(r => (r as { code: string }).code === 'audit_interne') as {
      permissions: Array<{ module: string; action: string }>;
    };
    expect(audit.permissions).toHaveLength(2);
  });

  it.skipIf(!reachable)('crée une agence et rattache un utilisateur (0033)', async () => {
    const t = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPF'");
    const tenantId = t.rows[0].id;

    // Création d'une agence rattachée au siège (parent par défaut).
    let structure!: { id: string; type: string; name: string; zone: string | null };
    await asRequest({ userId: platformAdminId }, async () => {
      structure = (await createTenantStructure(platformAdminId, tenantId, {
        name: 'Agence Plateau',
        type: 'agence',
        zone: 'Dakar',
      })) as typeof structure;
    });
    expect(structure.type).toBe('agence');
    expect(structure.name).toBe('Agence Plateau');

    // Doublon de nom dans le même opérateur → rejeté.
    await expect(
      asRequest({ userId: platformAdminId }, async () => {
        await createTenantStructure(platformAdminId, tenantId, {
          name: 'Agence Plateau',
          type: 'agence',
        });
      })
    ).rejects.toThrow(/existe déjà/);

    // L'utilisateur peut être rattaché à la nouvelle agence.
    let user!: { id: string; email: string; roles: string[] };
    await asRequest({ userId: platformAdminId }, async () => {
      user = (await createTenantUser(platformAdminId, tenantId, {
        structureId: structure.id,
        email: 'caissier-plateau@testpf.imf',
        password: 'Asuka2026!Test',
        firstName: 'Caissier',
        lastName: 'Plateau',
        roleCodes: ['caissier'],
      })) as typeof user;
    });
    expect(user.email).toBe('caissier-plateau@testpf.imf');

    // La liste des utilisateurs montre le rattachement à la nouvelle agence.
    let users: unknown[] = [];
    await asRequest({ userId: platformAdminId }, async () => {
      users = await listTenantUsers(platformAdminId, tenantId);
    });
    const plateau = users.find(
      u => (u as { email: string }).email === 'caissier-plateau@testpf.imf'
    ) as { structure_name: string; roles: string[] };
    expect(plateau.structure_name).toBe('Agence Plateau');
    expect(plateau.roles).toEqual(['caissier']);

    // Nettoyage des données du test (mode maintenance audit — 0006).
    await cleanupTenant(tenantId);
  });
});
