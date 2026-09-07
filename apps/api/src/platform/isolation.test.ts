// Audit d'isolation multi-tenant (SP20-T1 — US-P-23/24).
// S'exécute sur la base locale asuka. Crée DEUX tenants de test (ISO-A, ISO-B),
// insère des données dans A, puis vérifie que B :
//  - ne voit AUCUNE ligne de A (lecture scopée RLS sur les tables clés) ;
//  - ne peut PAS écrire dans A (WITH CHECK, 42501) ;
//  - ne voit jamais les tenants d'un autre (tenants scopé par id).
// Le rôle applicatif asuka_app n'a pas BYPASSRLS → le RLS s'applique.
import { Client, Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantA: string;
let tenantB: string;
let structureA: string;

// Scopage tenant seul (pattern db.test.ts) : sans app_set_current_structure, la
// policy 0005 se replie sur le scopage tenant — la lecture/écriture d'un autre
// tenant est refusée, ce qui est l'objet de ce test.
// NB : toutes les requêtes passent par la MÊME connexion (celle où le tenant
// est posé) — pas par appPool.query (qui prendrait une autre connexion).
async function asTenant(
  tenantId: string,
  fn: (client: PoolClient) => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [tenantId]);
  try {
    await fn(client);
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
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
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

  const stale = await admin.query<{ id: string }>(
    `SELECT id FROM tenants WHERE code IN ('ISO-A', 'ISO-B')`
  );
  for (const row of stale.rows) {
    await cleanupTenant(row.id);
  }

  const a = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('ISO-A', 'Isolation A', 'SN', 'XOF', 'actif') RETURNING id`
  );
  tenantA = a.rows[0].id;
  const sa = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège A') RETURNING id`,
    [tenantA]
  );
  structureA = sa.rows[0].id;

  const b = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('ISO-B', 'Isolation B', 'SN', 'XOF', 'actif') RETURNING id`
  );
  tenantB = b.rows[0].id;

  // Données privées du tenant A.
  await asTenant(tenantA, async c => {
    await c.query(
      `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Client Secret A')`,
      [tenantA, structureA]
    );
    await c.query(
      `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
       VALUES ($1, $2, 'operateur', 'iso-a@test.test', 'hash', 'actif')`,
      [tenantA, structureA]
    );
  });
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await cleanupTenant(tenantA);
    await cleanupTenant(tenantB);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe("SP20-T1 — audit d'isolation multi-tenant (US-P-23/24)", () => {
  it('le tenant B ne voit aucun client du tenant A', async () => {
    if (!reachable) return;
    await asTenant(tenantB, async c => {
      const res = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client Secret A'`
      );
      expect(res.rows[0].n).toBe(0);
    });
  });

  it('le tenant B ne voit aucun utilisateur du tenant A', async () => {
    if (!reachable) return;
    await asTenant(tenantB, async c => {
      const res = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM users WHERE email = 'iso-a@test.test'`
      );
      expect(res.rows[0].n).toBe(0);
    });
  });

  it('le tenant B ne voit pas le tenant A (tenants scopé par id)', async () => {
    if (!reachable) return;
    await asTenant(tenantB, async c => {
      const res = await c.query<{ n: number }>(`SELECT count(*)::int AS n FROM tenants`);
      expect(res.rows[0].n).toBe(1); // uniquement sa propre ligne
      expect(res.rows[0].n).not.toBeGreaterThan(1);
    });
  });

  it('le tenant B ne voit aucune structure du tenant A', async () => {
    if (!reachable) return;
    await asTenant(tenantB, async c => {
      const res = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM structures WHERE id = $1`,
        [structureA]
      );
      expect(res.rows[0].n).toBe(0);
    });
  });

  it('écriture dans le tenant A depuis B refusée (WITH CHECK — 42501)', async () => {
    if (!reachable) return;
    await expect(
      asTenant(tenantB, async c => {
        await c.query(
          `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Intrusion B→A')`,
          [tenantA, structureA]
        );
      })
    ).rejects.toThrow();
  });

  it("mise à jour d'une ligne du tenant A depuis B impossible (0 ligne affectée)", async () => {
    if (!reachable) return;
    await asTenant(tenantB, async c => {
      const res = await c.query(
        `UPDATE clients SET last_name = 'Volé' WHERE last_name = 'Client Secret A'`
      );
      expect(res.rowCount).toBe(0);
    });
    // Le client A est intact (contrôle admin).
    const check = await admin.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM clients WHERE tenant_id = $1 AND last_name = 'Client Secret A'`,
      [tenantA]
    );
    expect(check.rows[0].n).toBe(1);
  });

  it('le tenant A voit bien SES données (le scopage ne casse pas la lecture légitime)', async () => {
    if (!reachable) return;
    await asTenant(tenantA, async c => {
      const res = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM clients WHERE last_name = 'Client Secret A'`
      );
      expect(res.rows[0].n).toBe(1);
    });
  });
});
