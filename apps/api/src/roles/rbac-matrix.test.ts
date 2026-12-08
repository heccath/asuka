// ES-RBAC-MATRIX-TEST (phase 4, decisions-phase4.md) : verrouille la matrice
// des huit rôles métier par de VRAIS appels gatePermission/requirePermission,
// sur les comptes RÉELS créés par les seeds (0007/0009/0012) — pas des rôles
// de test ad hoc (contrairement à la plupart des autres suites RBAC du
// dépôt). Casse si un futur changement de seed élargit ou rétrécit
// silencieusement un rôle, ce que `rbac-matrix.test.ts` manquait jusqu'ici
// (constat de etat-systeme.md §8.1.2, repris par plan-erp-global.md).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gatePermission, requirePermission } from '../common/auth/permissions.js';
import { requestContext } from '../db/context.js';
import {
  createStructureRow,
  createUser as createTestUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

const SEED_SCRIPT = fileURLToPath(
  new URL('../../../../packages/database/scripts/seed.mjs', import.meta.url)
);

/**
 * Rejoue les seeds (idempotents) avant de lire la matrice. Nécessaire ici,
 * et nulle part ailleurs dans le dépôt : d'autres suites purgent des rôles
 * aux codes SEED (`caissier`, `agent` — `purgeTestRoles`) pour les recréer à
 * leur façon, sans garantir qu'un fichier exécuté APRÈS les retrouve tels que
 * le seed les livre. `fileParallelism: false` sérialise les fichiers, mais
 * ne garantit aucun ORDRE entre eux : cette suite est la seule à dépendre de
 * la matrice SEED elle-même (pas d'un rôle de test ad hoc), donc la seule à
 * devoir la restaurer explicitement plutôt que de supposer qu'elle est
 * encore intacte.
 */
function reseedBusinessRoles(databaseUrl: string): void {
  execFileSync(process.execPath, [SEED_SCRIPT], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'pipe',
  });
}

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let structureId: string;

// Les huit rôles métier cibles de la phase 4 (DEC-P4-roles) — sans parent_id,
// sans les variantes dg_cash/dg_groups/dg_roles/dg_structures supprimées par
// la migration 0103.
const ROLE_CODES = [
  'agent',
  'agent_portail',
  'agent_groups',
  'caissier',
  'chef_agence',
  'dg',
  'comptable',
  'recouvrement',
] as const;

const userByRole = new Map<string, string>();

async function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
  try {
    return await requestContext.run(client, fn);
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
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
  appPool = new Pool({ connectionString: APP_URL, max: 2 });
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  reseedBusinessRoles(ADMIN_URL);

  structureId = await createStructureRow(admin, 'Siège RBAC Matrix', 'siege', undefined, 'Dakar');

  // Un compte PAR rôle réel, rattaché directement (jamais via createTestRole :
  // on veut la matrice telle que les seeds la livrent, pas une matrice de test).
  for (const code of ROLE_CODES) {
    const userId = await createTestUser(admin, `matrix-${code}@test.test`, 'hash', structureId);
    const role = await admin.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [code]);
    if (!role.rows[0]) {
      throw new Error(`Rôle « ${code} » introuvable en base — seed 0009/0012 non appliqué ?`);
    }
    await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1::uuid, $2::uuid)`, [
      userId,
      role.rows[0].id,
    ]);
    userByRole.set(code, userId);
  }
});

afterAll(async () => {
  if (!reachable) return;
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await resetBusinessData(admin);
  await admin.end();
  await appPool.end();
});

describe('matrice RBAC des huit rôles métier (ES-RBAC-MATRIX-TEST, phase 4)', () => {
  it.skipIf(!reachable)('exactement huit rôles métier, aucun avec parent_id', async () => {
    const rows = await admin.query<{ code: string; parent_id: string | null }>(
      `SELECT code, parent_id FROM roles WHERE code = ANY($1::text[])`,
      [ROLE_CODES]
    );
    expect(rows.rows).toHaveLength(8);
    expect(rows.rows.every(r => r.parent_id === null)).toBe(true);
  });

  it.skipIf(!reachable)(
    'les variantes dg_cash/dg_groups/dg_roles/dg_structures ont disparu (DEC-P4-roles)',
    async () => {
      const rows = await admin.query(
        `SELECT code FROM roles WHERE code IN ('dg_cash','dg_groups','dg_roles','dg_structures')`
      );
      expect(rows.rows).toHaveLength(0);
    }
  );

  it.skipIf(!reachable)(
    'le socle super_admin porte exactement 77 permissions (ES-RBAC-77-76)',
    async () => {
      const rows = await admin.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id WHERE r.code = 'super_admin'`
      );
      expect(Number(rows.rows[0].n)).toBe(77);
    }
  );

  it.skipIf(!reachable)(
    'le caissier n’a NI comptabilite.* NI reporting.* (TODO historique du seed 0010)',
    async () => {
      const caissierId = userByRole.get('caissier')!;
      await asUser(caissierId, async () => {
        expect(await requirePermission(caissierId, 'comptabilite', 'lire')).toBe(false);
        expect(await requirePermission(caissierId, 'comptabilite', 'executer')).toBe(false);
        expect(await requirePermission(caissierId, 'reporting', 'lire')).toBe(false);
      });
    }
  );

  it.skipIf(!reachable)(
    'comptabilite.lire est détenue par exactement {comptable, dg}',
    async () => {
      const holders = await admin.query<{ code: string }>(
        `SELECT r.code FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
        WHERE rp.module = 'comptabilite' AND rp.action = 'lire'
          AND r.code = ANY($1::text[]) ORDER BY r.code`,
        [ROLE_CODES]
      );
      expect(holders.rows.map(r => r.code)).toEqual(['comptable', 'dg']);
    }
  );

  it.skipIf(!reachable)(
    'aucun rôle métier n’a de permission effective vide (symptôme « menu vide »)',
    async () => {
      for (const code of ROLE_CODES) {
        const userId = userByRole.get(code)!;
        const perms = await admin.query(`SELECT 1 FROM app_user_permissions($1::uuid) LIMIT 1`, [
          userId,
        ]);
        expect(perms.rows.length, `rôle ${code} sans permission effective`).toBeGreaterThan(0);
      }
    }
  );

  it.skipIf(!reachable)(
    '403 par rôle sur des routes d’écriture représentatives (roles.supprimer, comptabilite.executer, credits.octroyer, caisse.encaisser)',
    async () => {
      const criticalWriteActions: [string, string][] = [
        ['roles', 'supprimer'],
        ['comptabilite', 'executer'],
        ['credits', 'octroyer'],
        ['caisse', 'encaisser'],
      ];
      for (const code of ROLE_CODES) {
        const userId = userByRole.get(code)!;
        await asUser(userId, async () => {
          for (const [module, action] of criticalWriteActions) {
            const effectiveHolders: Record<string, string[]> = {
              'roles.supprimer': [],
              'comptabilite.executer': ['comptable'],
              'credits.octroyer': ['dg'],
              'caisse.encaisser': ['caissier', 'chef_agence', 'dg'],
            };
            const shouldHold = effectiveHolders[`${module}.${action}`].includes(code);
            if (shouldHold) {
              await expect(gatePermission(userId, module, action)).resolves.toBeUndefined();
            } else {
              await expect(gatePermission(userId, module, action)).rejects.toThrow(
                new RegExp(`Permission ${module}\\.${action} requise`)
              );
            }
          }
        });
      }
    }
  );
});
