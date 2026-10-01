// Tests d'intégration de la couche d'accès & audit (SP2-T1 — migration 0006).
// S'exécutent sur la base locale asuka (comme db.test.ts / structure.test.ts).
//
// Scénario : siège (racine) → agence A + agence B, clients A/B.
// Vérifie :
//  1. audit_log en écriture seule : UPDATE/DELETE interdits (DoD), y compris
//     pour le rôle admin (trigger) — mode maintenance réservé aux recettes ;
//  2. auditWrite dérive structure/acteur du contexte de requête ;
//  3. le repository générique est scopé par structure (RLS) et trace l'audit
//     (create/update/soft_delete avec before/after).
//
// ⚠️ Opérateur UNIQUE (ADR-007) : `audit_log` n'a plus de `tenant_id`
// (migration 0053) — les vérifications se font sur `action` (+ `entity_id`).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { auditWrite } from './audit.js';
import { requestContext } from './context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from './operator-fixtures.js';
import { createRepository } from './repository.js';
import { clients } from './schema.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let siegeId: string;
let agenceAId: string;
let agenceBId: string;
let userAId: string;
let userBId: string;
let clientAId: string;

// Simule une requête HTTP : transaction + structure/acteur posés, puis
// exécute fn dans le contexte ALS (getDb() → cette connexion). Le COMMIT laisse
// les lignes en base (vérifiables par admin) — nettoyées en afterAll.
async function asRequest(
  ctx: { structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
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

  await operatorId(admin);
  await resetBusinessData(admin);

  siegeId = await createStructureRow(admin, 'Siège I', 'siege');
  agenceAId = await createStructureRow(admin, 'Agence A', 'agence', siegeId);
  agenceBId = await createStructureRow(admin, 'Agence B', 'agence', siegeId);

  userAId = await createUser(admin, 'a@testi.test', 'hash', agenceAId);
  userBId = await createUser(admin, 'b@testi.test', 'hash', agenceBId);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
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
    await asRequest({ structureId: agenceAId, userId: userAId }, async () => {
      await auditWrite({
        action: 'access.test',
        entityType: 'access_test',
        after: { ok: true },
        terminal: 'vitest',
      });
    });
    const res = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log WHERE action = 'access.test'`
    );
    expect(res.rows[0].n).toBe(1);
  });

  it('UPDATE interdit même pour le rôle admin (trigger 0006)', async () => {
    if (!reachable) return;
    await expect(
      admin.query(`UPDATE audit_log SET action = 'tampered' WHERE action = 'access.test'`)
    ).rejects.toThrow(/écriture seule/);
  });

  it('DELETE interdit même pour le rôle admin (trigger 0006)', async () => {
    if (!reachable) return;
    await expect(admin.query(`DELETE FROM audit_log WHERE action = 'access.test'`)).rejects.toThrow(
      /écriture seule/
    );
  });

  it('le mode maintenance (recettes) autorise le nettoyage', async () => {
    if (!reachable) return;
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await expect(
      admin.query(`DELETE FROM audit_log WHERE action = 'access.test'`)
    ).resolves.toBeDefined();
    await admin.query(`SELECT set_config('app.audit_maintenance', 'off', false)`);
  });
});

describe('auditWrite — contexte dérivé (tenant/structure/acteur)', () => {
  it('journalise with la structure et l’acteur du contexte de requête', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceAId, userId: userAId }, async () => {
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
       WHERE action = 'access.derive'`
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
    await asRequest({ structureId: agenceAId, userId: userAId }, async () => {
      const c = await clientRepo.insert({
        structureId: agenceAId,
        lastName: 'Client A',
      });
      clientAId = c.id;
    });
    const res = await admin.query<{ after: { lastName: string }; user_id: string }>(
      `SELECT after, user_id FROM audit_log
       WHERE action = 'clients.create'`
    );
    expect(res.rows[0].after.lastName).toBe('Client A');
    expect(res.rows[0].user_id).toBe(userAId);
  });

  it('l’agence A ne voit pas les clients de l’agence B (scopage RLS)', async () => {
    if (!reachable) return;
    // Client B créé en admin (hors scopage), puis requête scopée agence A
    const cB = await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, last_name)
       VALUES ($1, 'Client B') RETURNING id`,
      [agenceBId]
    );
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ structureId: agenceAId }, async () => {
      const mine = await clientRepo.findById(clientAId);
      expect(mine?.lastName).toBe('Client A');
      const other = await clientRepo.findById(cB.rows[0].id);
      expect(other).toBeUndefined(); // RLS : agence A ne voit pas le client B
      const list = await clientRepo.list();
      expect(list.map(c => c.lastName).sort()).toEqual(['Client A']);
    });
    // Symétrique : l'agence B voit SON client et pas celui de A. Avant 0052,
    // c'était vérifié entre deux TENANTS ; l'invariant utile reste le même
    // au niveau de la structure.
    await asRequest({ structureId: agenceBId, userId: userBId }, async () => {
      expect((await clientRepo.findById(cB.rows[0].id))?.lastName).toBe('Client B');
      expect(await clientRepo.findById(clientAId)).toBeUndefined();
      const listB = await clientRepo.list();
      expect(listB.map(c => c.lastName)).toEqual(['Client B']);
    });
  });

  it('update : audit avec before/after', async () => {
    if (!reachable) return;
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ structureId: agenceAId, userId: userAId }, async () => {
      await clientRepo.update(clientAId, { firstName: 'Alima' });
    });
    const res = await admin.query<{
      before: { firstName: string | null };
      after: { firstName: string };
    }>(
      `SELECT before, after FROM audit_log
       WHERE action = 'clients.update'`
    );
    expect(res.rows[0].before.firstName).toBeNull();
    expect(res.rows[0].after.firstName).toBe('Alima');
  });

  it('softDelete : deleted_at posé + audit soft_delete, findById ne renvoie plus la ligne', async () => {
    if (!reachable) return;
    const clientRepo = createRepository(clients, { entityType: 'clients' });
    await asRequest({ structureId: agenceAId, userId: userAId }, async () => {
      const deleted = await clientRepo.softDelete(clientAId);
      expect(deleted?.deletedAt).not.toBeNull();
      const again = await clientRepo.findById(clientAId);
      expect(again).toBeUndefined();
    });
    const res = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'clients.soft_delete'`
    );
    expect(res.rows[0].n).toBe(1);
  });
});
