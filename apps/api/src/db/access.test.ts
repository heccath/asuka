// Tests d'intégration de la couche d'accès & audit (SP2-T1 — migration 0006).
// S'exécutent sur la base locale asuka (comme db.test.ts / structure.test.ts).
//
// Scénario : tenant TESTI, siège (racine) → agence A + agence B, clients A/B.
// Vérifie :
//  1. audit_log en écriture seule : UPDATE/DELETE interdits (DoD), y compris
//     pour le rôle admin (trigger) — mode maintenance réservé aux recettes ;
//  2. auditWrite dérive tenant/structure/acteur du contexte de requête ;
//  3. le repository générique est scopé par structure (RLS) et trace l'audit
//     (create/update/soft_delete avec before/after).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auditWrite } from './audit.js';
import { requestContext } from './context.js';
import { createRepository } from './repository.js';
import { clients } from './schema.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let siegeId: string;
let agenceAId: string;
let agenceBId: string;
let userAId: string;
let userBId: string;
let clientAId: string;

// Simule une requête HTTP : transaction + tenant/structure/acteur posés, puis
// exécute fn dans le contexte ALS (getDb() → cette connexion). Le COMMIT laisse
// les lignes en base (vérifiables par admin) — nettoyées en afterAll.
async function asRequest(
  ctx: { tenantId: string; structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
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

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTI', 'Tenant accès/audit', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;

  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège I') RETURNING id`,
    [tenantId]
  );
  siegeId = s.rows[0].id;
  const a = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, parent_id, type, name) VALUES ($1, $2, 'agence', 'Agence A') RETURNING id`,
    [tenantId, siegeId]
  );
  agenceAId = a.rows[0].id;
  const b = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, parent_id, type, name) VALUES ($1, $2, 'agence', 'Agence B') RETURNING id`,
    [tenantId, siegeId]
  );
  agenceBId = b.rows[0].id;

  const ua = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'a@testi.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceAId]
  );
  userAId = ua.rows[0].id;
  const ub = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'b@testi.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceBId]
  );
  userBId = ub.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(`DELETE FROM users WHERE id IN ($1::uuid, $2::uuid)`, [userAId, userBId]);
    await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [tenantId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [tenantId]);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('audit_log — écriture seule (DoD SP2-T1)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('l’INSERT via app_audit est possible (alimenté)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceAId, userId: userAId }, async () => {
      await auditWrite({
        action: 'access.test',
        entityType: 'access_test',
        after: { ok: true },
        terminal: 'vitest',
      });
    });
    const res = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1::uuid AND action = 'access.test'`,
      [tenantId]
    );
    expect(res.rows[0].n).toBe(1);
  });

  it('UPDATE interdit même pour le rôle admin (trigger 0006)', async () => {
    if (!reachable) return;
    await expect(
      admin.query(`UPDATE audit_log SET action = 'tampered' WHERE tenant_id = $1::uuid`, [tenantId])
    ).rejects.toThrow(/écriture seule/);
  });

  it('DELETE interdit même pour le rôle admin (trigger 0006)', async () => {
    if (!reachable) return;
    await expect(
      admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [tenantId])
    ).rejects.toThrow(/écriture seule/);
  });

  it('le mode maintenance (recettes) autorise le nettoyage', async () => {
    if (!reachable) return;
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await expect(
      admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid AND action = 'access.test'`, [
        tenantId,
      ])
    ).resolves.toBeDefined();
    await admin.query(`SELECT set_config('app.audit_maintenance', 'off', false)`);
  });
});

describe('auditWrite — contexte dérivé (tenant/structure/acteur)', () => {
  it('journalise with la structure et l’acteur du contexte de requête', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceAId, userId: userAId }, async () => {
      await auditWrite({
        action: 'access.derive',
        entityType: 'access_test',
        before: { v: 1 },
        after: { v: 2 },
      });
    });
    const res = await admin.query<{
      structure_id: string;
      user_id: string;
      before: unknown;
      after: unknown;
    }>(
      `SELECT structure_id, user_id, before, after FROM audit_log
       WHERE tenant_id = $1::uuid AND action = 'access.derive'`,
      [tenantId]
    );
    expect(res.rows[0]).toMatchObject({
      structure_id: agenceAId,
      user_id: userAId,
    });
    expect(res.rows[0].after).toEqual({ v: 2 });
  });
});

describe('Repository générique — scopé par structure + audit', () => {
  it('insert : audit create avec before=null et after=la ligne', async () => {
    if (!reachable) return;
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ tenantId, structureId: agenceAId, userId: userAId }, async () => {
      const c = await clientRepo.insert({
        tenantId,
        structureId: agenceAId,
        lastName: 'Client A',
      });
      clientAId = c.id;
    });
    const res = await admin.query<{ after: { lastName: string }; user_id: string }>(
      `SELECT after, user_id FROM audit_log
       WHERE tenant_id = $1::uuid AND action = 'clients.create'`,
      [tenantId]
    );
    expect(res.rows[0].after.lastName).toBe('Client A');
    expect(res.rows[0].user_id).toBe(userAId);
  });

  it('l’agence A ne voit pas les clients de l’agence B (scopage RLS)', async () => {
    if (!reachable) return;
    // Client B créé en admin (hors scopage), puis requête scopée agence A
    const cB = await admin.query<{ id: string }>(
      `INSERT INTO clients (tenant_id, structure_id, last_name)
       VALUES ($1, $2, 'Client B') RETURNING id`,
      [tenantId, agenceBId]
    );
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ tenantId, structureId: agenceAId }, async () => {
      const mine = await clientRepo.findById(clientAId);
      expect(mine?.lastName).toBe('Client A');
      const other = await clientRepo.findById(cB.rows[0].id);
      expect(other).toBeUndefined(); // RLS : agence A ne voit pas le client B
      const list = await clientRepo.list();
      expect(list.map(c => c.lastName).sort()).toEqual(['Client A']);
    });
  });

  it('update : audit avec before/after', async () => {
    if (!reachable) return;
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ tenantId, structureId: agenceAId, userId: userAId }, async () => {
      await clientRepo.update(clientAId, { firstName: 'Alima' });
    });
    const res = await admin.query<{
      before: { firstName: string | null };
      after: { firstName: string };
    }>(
      `SELECT before, after FROM audit_log
       WHERE tenant_id = $1::uuid AND action = 'clients.update'`,
      [tenantId]
    );
    expect(res.rows[0].before.firstName).toBeNull();
    expect(res.rows[0].after.firstName).toBe('Alima');
  });

  it('softDelete : deleted_at posé + audit soft_delete, findById ne renvoie plus la ligne', async () => {
    if (!reachable) return;
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ tenantId, structureId: agenceAId, userId: userAId }, async () => {
      const deleted = await clientRepo.softDelete(clientAId);
      expect(deleted?.deletedAt).not.toBeNull();
      const again = await clientRepo.findById(clientAId);
      expect(again).toBeUndefined();
    });
    const res = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
       WHERE tenant_id = $1::uuid AND action = 'clients.soft_delete'`,
      [tenantId]
    );
    expect(res.rows[0].n).toBe(1);
  });
});
