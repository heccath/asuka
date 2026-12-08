// Tests d'intégration Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18).
// S'exécutent sur la base locale asuka.
// Scénario : opérateur unique (ADR-007), structure siège, opérateur DG.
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
  createStructureRow,
  createTestRole,
  // ⚠️ Aliasé : `./service.js` exporte aussi un `createUser` (création métier
  // d'un compte portail avec ses rôles). Sans alias, l'import ci-dessous
  // serait masqué par celui-ci.
  createUser as createTestUser,
  operatorId,
  purgeTestRoles,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import {
  createUser,
  decideUser,
  getPortal,
  listFeatureFlags,
  listPendingUsers,
  listTeam,
  reassignTeam,
  setFeatureFlag,
  setUserManager,
  setUserRoles,
  setUserStatus,
  setUserStructure,
  updateBranding,
  updateSettings,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let userId: string;
// Décideur distinct du créateur (double validation BUG-3-002).
let deciderId: string;

/** Contexte applicatif : structure + utilisateur (plus de tenant — ADR-007). */
async function asRequest(
  ctx: { structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  // Opérateur unique (ADR-007) : purge globale. `roles` est un référentiel
  // préservé par le reset — le rôle de test est recréé par createTestRole.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await purgeTestRoles(admin, [
    'caissier',
    'agent',
    'instructeur_test',
    'decideur_test',
    'gov_test',
  ]);
  await createTestRole(admin, 'caissier', 'Caissier');

  structureId = await createStructureRow(admin, 'Siège Portail', 'siege', undefined, 'Dakar');
  userId = await createTestUser(admin, 'portail@test.test', 'hash', structureId);
  deciderId = await createTestUser(admin, 'decideur@test.test', 'hash', structureId);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
    await purgeTestRoles(admin, [
      'caissier',
      'agent',
      'instructeur_test',
      'decideur_test',
      'gov_test',
    ]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('portail self-service (SP18)', () => {
  it.skipIf(!reachable)('fournit la vue opérateur (US-P-18)', async () => {
    let view!: Awaited<ReturnType<typeof getPortal>>;
    await asRequest({ structureId, userId }, async () => {
      view = await getPortal();
    });
    // Opérateur unique : le portail lit le singleton `operator`, plus un
    // tenant de test. On compare donc au code réellement présent en base.
    const op = await admin.query<{ code: string; status: string }>(
      `SELECT code, status FROM operator LIMIT 1`
    );
    expect(view.tenant.code).toBe(op.rows[0].code);
    expect(view.tenant.status).toBe(op.rows[0].status);
    expect(view.tenant.code).not.toBe('');
    expect(view.kpis.users).toBe(2); // admin + décideur (BUG-3-002)
    expect(view.kpis.structures).toBe(1);
    expect(Array.isArray(view.features)).toBe(true);
  });

  it.skipIf(!reachable)('met à jour le branding (US-P-13)', async () => {
    let config!: Record<string, unknown>;
    await asRequest({ structureId, userId }, async () => {
      config = await updateBranding(userId, {
        displayName: 'IMF Portail',
        primaryColor: '#0f766e',
      });
    });
    expect((config.branding as Record<string, unknown>).displayName).toBe('IMF Portail');

    const db = await admin.query<{ branding: Record<string, unknown> }>(
      `SELECT config->>'branding' AS branding FROM operator LIMIT 1`
    );
    const branding = JSON.parse(db.rows[0].branding as unknown as string) as Record<
      string,
      unknown
    >;
    expect(branding.primaryColor).toBe('#0f766e');
  });

  it.skipIf(!reachable)('met à jour les paramètres (US-P-14)', async () => {
    let config!: Record<string, unknown>;
    await asRequest({ structureId, userId }, async () => {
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
    await asRequest({ structureId, userId }, async () => {
      flag = await setFeatureFlag(userId, 'tontine', true);
    });
    expect(flag).toEqual({ flagKey: 'tontine', enabled: true });

    // `tenant_feature_flags` a été supprimée (migration 0052) : les drapeaux
    // vivent dans `operator.config->'features'` (cf. setFeatureFlag).
    const db = await admin.query<{ enabled: boolean }>(
      `SELECT (config->'features'->>'tontine')::boolean AS enabled
         FROM operator LIMIT 1`
    );
    expect(db.rows[0].enabled).toBe(true);

    let flags!: Awaited<ReturnType<typeof listFeatureFlags>>;
    await asRequest({ structureId, userId }, async () => {
      flags = await listFeatureFlags();
    });
    expect(flags.some(f => f.flagKey === 'tontine' && f.enabled)).toBe(true);
  });

  it.skipIf(!reachable)('refuse un feature flag inconnu (US-P-17)', async () => {
    await expect(
      asRequest({ structureId, userId }, async () => {
        await setFeatureFlag(userId, 'flag_inexistant', true);
      })
    ).rejects.toThrow(/inconnu/);
  });

  it.skipIf(!reachable)('crée un utilisateur avec rôles (US-P-12)', async () => {
    let created!: Awaited<ReturnType<typeof createUser>>;
    await asRequest({ structureId, userId }, async () => {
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
      asRequest({ structureId, userId }, async () => {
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
    await asRequest({ structureId, userId }, async () => {
      pending = await listPendingUsers();
    });
    // caisse2 (test précédent) est en attente — au moins ce compte.
    expect(pending.some(u => u.email === 'caisse2@test.test')).toBe(true);
    expect(pending.every(u => u.status === 'en_attente')).toBe(true);
  });

  it.skipIf(!reachable)("refuse l'auto-approbation (double validation, BUG-3-002)", async () => {
    await expect(
      asRequest({ structureId, userId }, async () => {
        await decideUser(userId, userId, 'actif');
      })
    ).rejects.toThrow(/propre compte/);
  });

  it.skipIf(!reachable)('refuse la décision par le créateur du compte (BUG-3-002)', async () => {
    let targetId!: string;
    await asRequest({ structureId, userId }, async () => {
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
      asRequest({ structureId, userId }, async () => {
        await decideUser(userId, targetId, 'actif');
      })
    ).rejects.toThrow(/créateur/);
  });

  it.skipIf(!reachable)('approuve un compte en attente (BUG-3-002)', async () => {
    let targetId!: string;
    await asRequest({ structureId, userId }, async () => {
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
    await asRequest({ structureId, userId: deciderId }, async () => {
      decided = await decideUser(deciderId, targetId, 'actif');
    });
    expect(decided.status).toBe('actif');

    // Double décision refusée (409).
    await expect(
      asRequest({ structureId, userId: deciderId }, async () => {
        await decideUser(deciderId, targetId, 'actif');
      })
    ).rejects.toThrow(/pas en attente/);
  });

  it.skipIf(!reachable)('refuse un compte avec motif obligatoire (BUG-3-002)', async () => {
    let targetId!: string;
    await asRequest({ structureId, userId }, async () => {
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
      asRequest({ structureId, userId: deciderId }, async () => {
        await decideUser(deciderId, targetId, 'refusee');
      })
    ).rejects.toThrow(/Motif/);

    // Avec motif → refusee + motif persisté (décision par le décideur).
    let decided!: Awaited<ReturnType<typeof decideUser>>;
    await asRequest({ structureId, userId: deciderId }, async () => {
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
      await asRequest({ structureId, userId }, async () => {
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
        asRequest({ structureId, userId }, async () => {
          await setUserStatus(userId, targetId, 'desactive');
        })
      ).rejects.toThrow(/attente d'approbation/);

      let status!: string;
      await asRequest({ structureId, userId: deciderId }, async () => {
        await decideUser(deciderId, targetId, 'actif');
      });
      await asRequest({ structureId, userId }, async () => {
        status = (await setUserStatus(userId, targetId, 'desactive')).status;
      });
      expect(status).toBe('desactive');

      await expect(
        asRequest({ structureId, userId }, async () => {
          await setUserStatus(userId, userId, 'desactive');
        })
      ).rejects.toThrow(/propre compte/);
    }
  );

  it.skipIf(!reachable)('change les rôles d’un utilisateur (US-P-12, test direction)', async () => {
    // Rôle agent + utilisateur cible créés pour ce test (la suite tourne en
    // parallèle — pas de dépendance entre tests).
    await createTestRole(admin, 'agent', 'Agent');
    let targetId!: string;
    await asRequest({ structureId, userId }, async () => {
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
    await asRequest({ structureId, userId }, async () => {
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
      asRequest({ structureId, userId }, async () => {
        await setUserRoles(userId, targetId, ['role_inexistant']);
      })
    ).rejects.toThrow(/Rôle/);
    await expect(
      asRequest({ structureId, userId }, async () => {
        await setUserRoles(userId, targetId, []);
      })
    ).rejects.toThrow(/Au moins un rôle/);
  });

  it.skipIf(!reachable)('change l’agence de rattachement d’un utilisateur (audité)', async () => {
    const agenceId = await createStructureRow(
      admin,
      'Agence Rattachement',
      'agence',
      structureId,
      'Pikine'
    );
    const targetId = await createTestUser(admin, 'rattache@test.test', 'hash', structureId);

    await asRequest({ structureId, userId }, async () => {
      await setUserStructure(userId, targetId, agenceId);
    });
    const row = await admin.query<{ structure_id: string }>(
      `SELECT structure_id FROM users WHERE id = $1::uuid`,
      [targetId]
    );
    expect(row.rows[0].structure_id).toBe(agenceId);

    // Structure inconnue refusée.
    await expect(
      asRequest({ structureId, userId }, async () => {
        await setUserStructure(userId, targetId, '00000000-0000-4000-8000-000000000000');
      })
    ).rejects.toThrow(/Structure introuvable/);

    // Niveau opérateur (sans structure de rattachement) : tout le tenant est dans le périmètre.
    const siegeId = await createStructureRow(admin, 'Siège Opérateur', 'siege', undefined, 'Dakar');
    await asRequest({ structureId: null as unknown as string, userId }, async () => {
      await setUserStructure(userId, targetId, siegeId);
    });
    const moved = await admin.query<{ structure_id: string }>(
      `SELECT structure_id FROM users WHERE id = $1::uuid`,
      [targetId]
    );
    expect(moved.rows[0].structure_id).toBe(siegeId);
  });

  // ---------------------------------------------------------------------------
  // RG-Q5-CUMUL (phase 4) : séparation des tâches du cycle de crédit.
  // ---------------------------------------------------------------------------
  it.skipIf(!reachable)(
    'refuse le cumul instruction + décision du cycle de crédit (RG-Q5-CUMUL)',
    async () => {
      await createTestRole(admin, 'instructeur_test', 'Instructeur', {
        permissions: [
          { module: 'credits', action: 'creer' },
          { module: 'credits', action: 'evaluer' },
        ],
      });
      await createTestRole(admin, 'decideur_test', 'Décideur', {
        permissions: [{ module: 'credits', action: 'decider' }],
      });

      await expect(
        asRequest({ structureId, userId }, async () => {
          await createUser(userId, {
            email: 'cumul@test.test',
            phone: '+221770000120',
            password: 'MotDePasse123!',
            firstName: 'Cumul',
            lastName: 'Test',
            structureId,
            roleCodes: ['instructeur_test', 'decideur_test'],
          });
        })
      ).rejects.toThrow(/RG-Q5-CUMUL/);

      // Chaque rôle seul reste autorisé — la règle porte sur le cumul, pas sur
      // la permission elle-même.
      let created!: Awaited<ReturnType<typeof createUser>>;
      await asRequest({ structureId, userId }, async () => {
        created = await createUser(userId, {
          email: 'instructeur@test.test',
          phone: '+221770000121',
          password: 'MotDePasse123!',
          firstName: 'Instructeur',
          lastName: 'Seul',
          structureId,
          roleCodes: ['instructeur_test'],
        });
      });
      expect(created.roles).toEqual(['instructeur_test']);
    }
  );

  // ---------------------------------------------------------------------------
  // fin-C2 (phase 4) : aucune élévation vers l'autorité RBAC (roles.configurer).
  // ---------------------------------------------------------------------------
  it.skipIf(!reachable)(
    'refuse à un compte sans roles.configurer de créer un compte qui en reçoit (fin-C2)',
    async () => {
      await createTestRole(admin, 'gov_test', 'Gouvernance', {
        permissions: [{ module: 'roles', action: 'configurer' }],
      });
      // `userId` (acteur de ce fichier de test) ne porte aucun rôle, donc
      // aucune permission — y compris pas `roles.configurer`.
      await expect(
        asRequest({ structureId, userId }, async () => {
          await createUser(userId, {
            email: 'gov@test.test',
            phone: '+221770000122',
            password: 'MotDePasse123!',
            firstName: 'Gov',
            lastName: 'Test',
            structureId,
            roleCodes: ['gov_test'],
          });
        })
      ).rejects.toThrow(/Élévation de privilège/);
    }
  );

  // ---------------------------------------------------------------------------
  // Sous-utilisateurs (fin-C1/C3/C4, phase 4).
  // ---------------------------------------------------------------------------
  describe('sous-utilisateurs (phase 4)', () => {
    it.skipIf(!reachable)(
      'rattache un sous-utilisateur, refuse l’auto-rattachement et le cycle (fin-C1)',
      async () => {
        const managerId = await createTestUser(admin, 'manager-c1@test.test', 'hash', structureId);
        const subId = await createTestUser(admin, 'sub-c1@test.test', 'hash', structureId);

        await asRequest({ structureId, userId }, async () => {
          await setUserManager(userId, subId, managerId);
        });
        const row = await admin.query<{ manager_id: string }>(
          `SELECT manager_id FROM users WHERE id = $1::uuid`,
          [subId]
        );
        expect(row.rows[0].manager_id).toBe(managerId);

        // Auto-rattachement refusé (service — avant même le trigger SQL).
        await expect(
          asRequest({ structureId, userId }, async () => {
            await setUserManager(userId, subId, subId);
          })
        ).rejects.toThrow(/propre responsable/);

        // Cycle refusé EN BASE (trigger app_users_manager_guard, migration 0104) :
        // manager-c1 ne peut pas être rattaché à sub-c1, qui est déjà son sous-utilisateur.
        await expect(
          asRequest({ structureId, userId }, async () => {
            await setUserManager(userId, managerId, subId);
          })
        ).rejects.toThrow(/Cycle de rattachement/);
      }
    );

    it.skipIf(!reachable)(
      'liste l’équipe directe et indirecte d’un responsable (fin-C3)',
      async () => {
        const topId = await createTestUser(admin, 'top-c3@test.test', 'hash', structureId);
        const midId = await createTestUser(admin, 'mid-c3@test.test', 'hash', structureId);
        const leafId = await createTestUser(admin, 'leaf-c3@test.test', 'hash', structureId);

        await asRequest({ structureId, userId }, async () => {
          await setUserManager(userId, midId, topId);
          await setUserManager(userId, leafId, midId);
        });

        let team!: Awaited<ReturnType<typeof listTeam>>;
        await asRequest({ structureId, userId }, async () => {
          team = await listTeam(topId);
        });
        const byId = new Map(team.map(m => [m.id, m.depth]));
        expect(byId.get(midId)).toBe(1);
        expect(byId.get(leafId)).toBe(2);
      }
    );

    it.skipIf(!reachable)(
      'réaffecte une équipe en lot, puis autorise la désactivation du responsable (fin-C3/C4)',
      async () => {
        const leavingId = await createTestUser(admin, 'leaving-c4@test.test', 'hash', structureId);
        const newManagerId = await createTestUser(
          admin,
          'nouveau-manager-c4@test.test',
          'hash',
          structureId
        );
        const subA = await createTestUser(admin, 'sub-a-c4@test.test', 'hash', structureId);
        const subB = await createTestUser(admin, 'sub-b-c4@test.test', 'hash', structureId);

        await asRequest({ structureId, userId }, async () => {
          await setUserManager(userId, subA, leavingId);
          await setUserManager(userId, subB, leavingId);
        });

        // fin-C4 : désactivation refusée tant que des sous-utilisateurs actifs
        // restent rattachés.
        await expect(
          asRequest({ structureId, userId }, async () => {
            await setUserStatus(userId, leavingId, 'desactive');
          })
        ).rejects.toThrow(/Réaffectez d'abord/);

        await asRequest({ structureId, userId }, async () => {
          await reassignTeam(userId, [subA, subB], newManagerId);
        });
        const reassigned = await admin.query<{ manager_id: string }>(
          `SELECT manager_id FROM users WHERE id = $1::uuid`,
          [subA]
        );
        expect(reassigned.rows[0].manager_id).toBe(newManagerId);

        // La désactivation réussit désormais, et révoque les sessions actives.
        await admin.query(
          `INSERT INTO user_sessions (user_id, token_jti, expires_at) VALUES ($1::uuid, $2, now() + interval '1 day')`,
          [leavingId, `jti-c4-${leavingId}`]
        );
        await asRequest({ structureId, userId }, async () => {
          await setUserStatus(userId, leavingId, 'desactive');
        });
        const session = await admin.query<{ revoked_at: string | null }>(
          `SELECT revoked_at FROM user_sessions WHERE user_id = $1::uuid`,
          [leavingId]
        );
        expect(session.rows[0].revoked_at).not.toBeNull();
      }
    );
  });
});
