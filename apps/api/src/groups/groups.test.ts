// Tests d'intégration — groupes solidaires (E2) :
//   1. DG (groupes.lire uniquement) : liste OK, constitution → 403 ;
//   2. constitution : 3 à 20 membres obligatoires, produit credit_groupe requis ;
//   3. constitution valide : groupe + 3 membres, détail, compteur de liste ;
//   4. ajout d'un membre : doublon → 409 ;
//   5. clôture du groupe.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashPassword } from '../auth/password.js';
import { requestContext } from '../db/context.js';

import { GroupsController } from './groups.controller.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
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

async function asRequest(
  ctx: { tenantId: string; structureId: string; userId: string },
  fn: () => Promise<unknown>
): Promise<unknown> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTGR'");
  for (const s of stale.rows) {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM solidary_groups WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM clients WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM products WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM users WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM roles WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM structures WHERE tenant_id = $1', [s.id]);
    await admin.query('DELETE FROM tenants WHERE id = $1', [s.id]);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTGR', 'Tenant Groupes', 'SN', 'XOF', 'actif') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège TESTGR') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;

  const dg = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'dg-gr@test.test', $3, 'actif') RETURNING id`,
    [tenantId, structureId, await hashPassword('Asuka2026!GrDg')]
  );
  dgId = dg.rows[0].id;
  const agent = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'agent-gr@test.test', $3, 'actif') RETURNING id`,
    [tenantId, structureId, await hashPassword('Asuka2026!GrAgent')]
  );
  agentId = agent.rows[0].id;

  const roleDg = await admin.query<{ id: string }>(
    `INSERT INTO roles (tenant_id, code, name) VALUES ($1, 'dg', 'DG') RETURNING id`,
    [tenantId]
  );
  await admin.query(
    `INSERT INTO role_permissions (role_id, module, action) VALUES ($1, 'groupes', 'lire')`,
    [roleDg.rows[0].id]
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
    dgId,
    roleDg.rows[0].id,
  ]);

  const roleAgent = await admin.query<{ id: string }>(
    `INSERT INTO roles (tenant_id, code, name) VALUES ($1, 'agent', 'Agent') RETURNING id`,
    [tenantId]
  );
  await admin.query(
    `INSERT INTO role_permissions (role_id, module, action) VALUES
     ($1, 'groupes', 'lire'), ($1, 'groupes', 'creer'), ($1, 'groupes', 'modifier')`,
    [roleAgent.rows[0].id]
  );
  await admin.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
    agentId,
    roleAgent.rows[0].id,
  ]);

  const pg = await admin.query<{ id: string }>(
    `INSERT INTO products (tenant_id, code, name, type, status)
     VALUES ($1, 'GRP-CREDIT', 'Crédit groupe', 'credit_groupe', 'actif') RETURNING id`,
    [tenantId]
  );
  productGroupeId = pg.rows[0].id;
  const pi = await admin.query<{ id: string }>(
    `INSERT INTO products (tenant_id, code, name, type, status)
     VALUES ($1, 'IND-CREDIT', 'Crédit individuel', 'credit_individuel', 'actif') RETURNING id`,
    [tenantId]
  );
  productIndivId = pi.rows[0].id;

  for (let i = 1; i <= 4; i += 1) {
    const c = await admin.query<{ id: string }>(
      `INSERT INTO clients (tenant_id, structure_id, last_name, first_name, phone, status)
       VALUES ($1, $2, 'Membre', 'N' || $3, '77 000 00 0' || $3, 'client') RETURNING id`,
      [tenantId, structureId, String(i)]
    );
    clientIds.push(c.rows[0].id);
  }
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query('DELETE FROM audit_log WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM solidary_groups WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM clients WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM products WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM users WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM roles WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM structures WHERE tenant_id = $1', [tenantId]);
    await admin.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('groupes solidaires (E2)', () => {
  it.skipIf(!reachable)('DG : liste autorisée, constitution refusée (403)', async () => {
    const list = (await asRequest({ tenantId, structureId, userId: dgId }, () =>
      controller.list(req(dgId))
    )) as { groups: Array<{ id: string }> };
    expect(Array.isArray(list.groups)).toBe(true);

    await expect(
      asRequest({ tenantId, structureId, userId: dgId }, () =>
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
      asRequest({ tenantId, structureId, userId: agentId }, () =>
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
      asRequest({ tenantId, structureId, userId: agentId }, () =>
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
    const created = (await asRequest({ tenantId, structureId, userId: agentId }, () =>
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

    const detail = (await asRequest({ tenantId, structureId, userId: agentId }, () =>
      controller.detail(req(agentId), groupId)
    )) as {
      group: { members: number; memberRows: Array<{ lastName: string; role: string | null }> };
    };
    expect(detail.group.memberRows).toHaveLength(3);
    expect(detail.group.memberRows.find(m => m.role === 'president')?.lastName).toBe('Membre');

    const list = (await asRequest({ tenantId, structureId, userId: agentId }, () =>
      controller.list(req(agentId))
    )) as { groups: Array<{ id: string; members: number }> };
    expect(list.groups.find(g => g.id === groupId)?.members).toBe(3);
  });

  it.skipIf(!reachable)('ajout de membre : doublon → 409', async () => {
    await expect(
      asRequest({ tenantId, structureId, userId: agentId }, () =>
        controller.addMember(req(agentId), groupId, { clientId: clientIds[0] })
      )
    ).rejects.toThrow(/déjà membre/);
  });

  it.skipIf(!reachable)('clôture du groupe', async () => {
    const closed = (await asRequest({ tenantId, structureId, userId: agentId }, () =>
      controller.close(req(agentId), groupId)
    )) as { group: { status: string } };
    expect(closed.group.status).toBe('cloture');
  });
});
