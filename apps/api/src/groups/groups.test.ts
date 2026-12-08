// Tests d'intégration — groupes solidaires (E2) :
//   1. DG (groupes.lire uniquement) : liste OK, constitution → 403 ;
//   2. constitution : 3 à 20 membres obligatoires, produit credit_groupe requis ;
//   3. constitution valide : groupe + 3 membres, détail, compteur de liste ;
//   4. ajout d'un membre : doublon → 409 ;
//   5. clôture du groupe.
//
// ⚠️ Opérateur UNIQUE (ADR-007) : plus de tenant, ni sur les utilisateurs,
// ni sur les produits.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { GroupsController } from './groups.controller.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let dgId: string;
let agentId: string;
let productGroupeId: string;
let productIndivId: string;
const clientIds: string[] = [];
let groupId: string;

const controller = new GroupsController();

function req(userId: string): Request {
  return { auth: { sub: userId } } as unknown as Request;
}

/** Contexte applicatif : transaction + structure + utilisateur (plus de tenant). */
async function asRequest(
  ctx: { structureId: string; userId: string },
  fn: () => Promise<unknown>
): Promise<unknown> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  try {
    const result = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return result;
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

  // Purge des données métier (audit_log est en écriture seule — 0006).
  // `products` est un référentiel préservé par le reset : on purge quand même
  // les deux produits de test, dont le code est unique.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE code IN ('GRP-CREDIT', 'IND-CREDIT'))`
  );
  await admin.query(`DELETE FROM products WHERE code IN ('GRP-CREDIT', 'IND-CREDIT')`);

  structureId = await createStructureRow(admin, 'Siège Groupes', 'siege');

  dgId = await createUser(
    admin,
    'dg-gr@test.test',
    await hashPassword('Asuka2026!GrDg'),
    structureId
  );
  agentId = await createUser(
    admin,
    'agent-gr@test.test',
    await hashPassword('Asuka2026!GrAgent'),
    structureId
  );

  // Code `jrole_*` (convention des rôles de test) : dg_groups a été supprimé
  // en phase 4 (DEC-P4-roles) — réutiliser son ancien code créerait un
  // conflit avec l'invariant du seed 0012 qui vérifie son absence.
  const roleDg = await createTestRole(admin, 'jrole_groups_dg', 'DG', {
    permissions: [{ module: 'groupes', action: 'lire' }],
  });
  await assignRole(admin, dgId, roleDg);

  const roleAgent = await createTestRole(admin, 'agent_groups', 'Agent', {
    permissions: [
      { module: 'groupes', action: 'lire' },
      { module: 'groupes', action: 'creer' },
      { module: 'groupes', action: 'modifier' },
    ],
  });
  await assignRole(admin, agentId, roleAgent);

  const pg = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('GRP-CREDIT', 'Crédit groupe', 'credit_groupe', 'actif') RETURNING id`
  );
  productGroupeId = pg.rows[0].id;
  const pi = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('IND-CREDIT', 'Crédit individuel', 'credit_individuel', 'actif') RETURNING id`
  );
  productIndivId = pi.rows[0].id;

  for (let i = 1; i <= 4; i += 1) {
    const c = await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, last_name, first_name, phone, status)
       VALUES ($1, 'Membre', 'N' || $2, '77 000 00 0' || $2, 'client') RETURNING id`,
      [structureId, String(i)]
    );
    clientIds.push(c.rows[0].id);
  }
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
    await admin.query(`DELETE FROM products WHERE code IN ('GRP-CREDIT', 'IND-CREDIT')`);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('groupes solidaires (E2)', () => {
  it.skipIf(!reachable)('DG : liste autorisée, constitution refusée (403)', async () => {
    const list = (await asRequest({ structureId, userId: dgId }, () =>
      controller.list(req(dgId))
    )) as { groups: Array<{ id: string }> };
    expect(Array.isArray(list.groups)).toBe(true);

    await expect(
      asRequest({ structureId, userId: dgId }, () =>
        controller.create(req(dgId), {
          name: 'Groupe interdit',
          productId: productGroupeId,
          members: [],
        })
      )
    ).rejects.toThrow(/Permission groupes.creer requise/);
  });

  it.skipIf(!reachable)('constitution : 3 membres minimum', async () => {
    await expect(
      asRequest({ structureId, userId: agentId }, () =>
        controller.create(req(agentId), {
          name: 'Trop petit',
          productId: productGroupeId,
          members: [{ clientId: clientIds[0] }, { clientId: clientIds[1] }],
        })
      )
    ).rejects.toThrow(/3 à 20 membres/);
  });

  it.skipIf(!reachable)('constitution : produit credit_groupe requis', async () => {
    await expect(
      asRequest({ structureId, userId: agentId }, () =>
        controller.create(req(agentId), {
          name: 'Mauvais produit',
          productId: productIndivId,
          members: [
            { clientId: clientIds[0] },
            { clientId: clientIds[1] },
            { clientId: clientIds[2] },
          ],
        })
      )
    ).rejects.toThrow(/credit_groupe/);
  });

  it.skipIf(!reachable)('constitution valide : groupe + membres + détail + liste', async () => {
    const created = (await asRequest({ structureId, userId: agentId }, () =>
      controller.create(req(agentId), {
        name: 'Solidarité TESTGR',
        productId: productGroupeId,
        members: [
          { clientId: clientIds[0], role: 'president' },
          { clientId: clientIds[1], role: 'tresorier' },
          { clientId: clientIds[2] },
        ],
      })
    )) as { group: { id: string; name: string; members: number } };
    groupId = created.group.id;
    expect(created.group.name).toBe('Solidarité TESTGR');
    expect(created.group.members).toBe(3);

    const detail = (await asRequest({ structureId, userId: agentId }, () =>
      controller.detail(req(agentId), groupId)
    )) as {
      group: { members: number; memberRows: Array<{ lastName: string; role: string | null }> };
    };
    expect(detail.group.memberRows).toHaveLength(3);
    expect(detail.group.memberRows.find(m => m.role === 'president')?.lastName).toBe('Membre');

    const list = (await asRequest({ structureId, userId: agentId }, () =>
      controller.list(req(agentId))
    )) as { groups: Array<{ id: string; members: number }> };
    expect(list.groups.find(g => g.id === groupId)?.members).toBe(3);
  });

  it.skipIf(!reachable)('ajout de membre : doublon → 409', async () => {
    await expect(
      asRequest({ structureId, userId: agentId }, () =>
        controller.addMember(req(agentId), groupId, { clientId: clientIds[0] })
      )
    ).rejects.toThrow(/déjà membre/);
  });

  it.skipIf(!reachable)('ajout puis retrait : motif, minimum 3 membres, historique', async () => {
    const run = <T>(fn: () => Promise<T>): Promise<T> =>
      asRequest({ structureId, userId: agentId }, fn) as Promise<T>;
    await run(() => controller.addMember(req(agentId), groupId, { clientId: clientIds[3] }));

    await expect(
      run(() => controller.removeMember(req(agentId), groupId, clientIds[3], { reason: ' ' }))
    ).rejects.toThrow(/motif/);
    await expect(
      run(() => controller.removeMember(req(dgId), groupId, clientIds[3], { reason: 'x' }))
    ).rejects.toThrow(/groupes.modifier/);

    await run(() =>
      controller.removeMember(req(agentId), groupId, clientIds[3], { reason: 'Départ du quartier' })
    );
    await expect(
      run(() => controller.removeMember(req(agentId), groupId, clientIds[3], { reason: 'encore' }))
    ).rejects.toThrow(/pas membre actif/);

    // Le groupe retombe à 3 membres actifs : plus aucun retrait possible.
    await expect(
      run(() => controller.removeMember(req(agentId), groupId, clientIds[2], { reason: 'Conflit' }))
    ).rejects.toThrow(/au moins 3 membres/);

    const detail = (await run(() => controller.detail(req(agentId), groupId))) as {
      group: {
        members: number;
        memberRows: Array<{ clientId: string; status: string; leftReason: string | null }>;
      };
    };
    expect(detail.group.members).toBe(3);
    const left = detail.group.memberRows.find(m => m.clientId === clientIds[3]);
    expect(left?.status).toBe('retire');
    expect(left?.leftReason).toBe('Départ du quartier');

    // Réintégration d'un ancien membre.
    await run(() => controller.addMember(req(agentId), groupId, { clientId: clientIds[3] }));
    const hist = (await run(() => controller.history(req(agentId), groupId))) as {
      history: Array<{ event: string; clientId: string }>;
    };
    expect(
      hist.history
        .filter(h => h.clientId === clientIds[3])
        .map(h => h.event)
        .sort()
    ).toEqual(['ajout', 'ajout', 'retrait']);
  });

  it.skipIf(!reachable)('clôture du groupe', async () => {
    const closed = (await asRequest({ structureId, userId: agentId }, () =>
      controller.close(req(agentId), groupId)
    )) as { group: { status: string } };
    expect(closed.group.status).toBe('cloture');
  });
});
