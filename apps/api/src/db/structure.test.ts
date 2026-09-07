// Tests d'intégration du scopage par structure (SP2 — migration 0005).
// S'exécutent sur la base locale asuka (comme db.test.ts / auth.test.ts).
//
// Scénario : tenant TESTE avec siège (racine) → agence A + agence B.
// actors.md §2 : « un chargé de crédit d'une agence ne voit que les clients de
// son agence », « le siège peut consulter toutes les agences ».
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let app: Client;
let reachable = true;

let tenantId: string;
let siegeId: string;
let agenceAId: string;
let agenceBId: string;
let clientAId: string;
let clientBId: string;
let userAId: string;
let userBId: string;
let tenant2Id: string;
let client2Id: string;

async function asCtx(
  client: Client,
  ctx: { tenantId: string; structureId?: string },
  fn: () => Promise<void>
): Promise<void> {
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
  if (ctx.structureId) {
    await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  }
  try {
    await fn();
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  }
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL, options: '-c timezone=UTC' });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  app = new Client({ connectionString: APP_URL, options: '-c timezone=UTC' });
  await app.connect();

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTE', 'Tenant structures', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;

  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège E') RETURNING id`,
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

  const ca = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Client A') RETURNING id`,
    [tenantId, agenceAId]
  );
  clientAId = ca.rows[0].id;
  const cb = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Client B') RETURNING id`,
    [tenantId, agenceBId]
  );
  clientBId = cb.rows[0].id;

  const ua = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'a@teste.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceAId]
  );
  userAId = ua.rows[0].id;
  const ub = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'b@teste.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceBId]
  );
  userBId = ub.rows[0].id;

  // Second tenant (contrôle de l'isolation des tables enfants)
  const t2 = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTF', 'Tenant F', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenant2Id = t2.rows[0].id;
  const s2 = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'agence', 'Agence F') RETURNING id`,
    [tenant2Id]
  );
  const c2 = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Client F') RETURNING id`,
    [tenant2Id, s2.rows[0].id]
  );
  client2Id = c2.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`DELETE FROM client_documents WHERE client_id IN ($1, $2)`, [
      clientAId,
      client2Id,
    ]);
    await admin.query(`DELETE FROM clients WHERE id IN ($1, $2, $3)`, [
      clientAId,
      clientBId,
      client2Id,
    ]);
    await admin.query(`DELETE FROM users WHERE id IN ($1, $2)`, [userAId, userBId]);
    await admin.query(`DELETE FROM structures WHERE tenant_id = $1`, [tenant2Id]);
    await admin.query(`DELETE FROM structures WHERE id IN ($1, $2, $3)`, [
      siegeId,
      agenceAId,
      agenceBId,
    ]);
    await admin.query(`DELETE FROM tenants WHERE id IN ($1, $2)`, [tenantId, tenant2Id]);
  } finally {
    await admin.end();
    await app.end();
  }
});

describe('Scopage par structure (migration 0005)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('l’agence A ne voit que les clients de son agence', async () => {
    if (!reachable) return;
    await asCtx(app, { tenantId, structureId: agenceAId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name IN ('Client A', 'Client B')`
      );
      expect(res.rows[0].n).toBe(1);
      const onlyA = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client A'`
      );
      expect(onlyA.rows[0].n).toBe(1);
    });
  });

  it('l’agence B ne voit que ses propres clients', async () => {
    if (!reachable) return;
    await asCtx(app, { tenantId, structureId: agenceBId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client B'`
      );
      expect(res.rows[0].n).toBe(1);
      const a = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client A'`
      );
      expect(a.rows[0].n).toBe(0);
    });
  });

  it('le siège (racine) voit toutes les agences (sous-arbre transitif)', async () => {
    if (!reachable) return;
    await asCtx(app, { tenantId, structureId: siegeId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name IN ('Client A', 'Client B')`
      );
      expect(res.rows[0].n).toBe(2);
    });
  });

  it('sans structure posée : repli sur le scopage tenant seul', async () => {
    if (!reachable) return;
    await asCtx(app, { tenantId }, async () => {
      const res = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name IN ('Client A', 'Client B')`
      );
      expect(res.rows[0].n).toBe(2);
    });
  });

  it('écriture dans une autre structure refusée (WITH CHECK)', async () => {
    if (!reachable) return;
    await expect(
      asCtx(app, { tenantId, structureId: agenceAId }, async () => {
        await app.query(
          `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Intrus B')`,
          [tenantId, agenceBId]
        );
      })
    ).rejects.toThrow();
  });

  it('les utilisateurs sont scopés par structure', async () => {
    if (!reachable) return;
    await asCtx(app, { tenantId, structureId: agenceAId }, async () => {
      const mine = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE id = $1`,
        [userAId]
      );
      expect(mine.rows[0].n).toBe(1);
      const other = await app.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE id = $1`,
        [userBId]
      );
      expect(other.rows[0].n).toBe(0);
    });
  });
});

describe('RLS des tables enfants sans tenant_id (migration 0005)', () => {
  it('un document est visible dans le tenant du client, invisible ailleurs', async () => {
    if (!reachable) return;
    // Document du client A (tenant TESTE) + document du client F (tenant TESTF)
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, storage_ref) VALUES ($1, 'cni', 's3/doc-a')`,
      [clientAId]
    );
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, storage_ref) VALUES ($1, 'cni', 's3/doc-f')`,
      [client2Id]
    );
    await asCtx(app, { tenantId }, async () => {
      const res = await app.query<{ n: number }>(`SELECT count(*)::int AS n FROM client_documents`);
      expect(res.rows[0].n).toBe(1); // seul le document du tenant TESTE
    });
    await asCtx(app, { tenantId: tenant2Id }, async () => {
      const res = await app.query<{ n: number }>(`SELECT count(*)::int AS n FROM client_documents`);
      expect(res.rows[0].n).toBe(1); // seul le document du tenant TESTF
    });
  });

  it('rattacher un document à un client d’un autre tenant est refusé (WITH CHECK)', async () => {
    if (!reachable) return;
    await expect(
      asCtx(app, { tenantId }, async () => {
        await app.query(
          `INSERT INTO client_documents (client_id, document_type, storage_ref) VALUES ($1, 'cni', 's3/intrus')`,
          [
            client2Id, // client du tenant TESTF
          ]
        );
      })
    ).rejects.toThrow();
  });
});
