// Tests d'intégration du socle données (SP1-T5) — s'exécutent sur la base
// locale asuka (DATABASE_URL). Ignorés automatiquement si la base est
// injoignable (ex. CI sans PostgreSQL).
//
// Deux connexions :
//  - admin   : postgres (superuser — le RLS ne s'applique pas, sert de contrôle) ;
//  - asuka_app : rôle applicatif SANS BYPASSRLS (le RLS s'applique — sujet du test).
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { pool } from './client.js';
import * as schema from './schema.js';
import { tenants } from './schema.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appClient: Client;
let demoTenantId: string;
let demoStructureId: string;
let testTenantId: string;
let testStructureId: string;
let reachable = true;

async function asTenant(client: Client, tenantId: string, fn: () => Promise<void>): Promise<void> {
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [tenantId]);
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
  appClient = new Client({ connectionString: APP_URL, options: '-c timezone=UTC' });
  await appClient.connect();

  // Tenant A (isolé, supprimé en afterAll) — les données de seed/test ont
  // été purgées (migration 0029) : le test crée ses propres tenants.
  // Purge idempotente des restes d'un run interrompu (audit en écriture seule).
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  for (const code of ['TESTDB', 'TESTDB2']) {
    const stale = await admin.query<{ id: string }>('SELECT id FROM tenants WHERE code = $1', [
      code,
    ]);
    for (const row of stale.rows) {
      await admin.query('DELETE FROM clients WHERE tenant_id = $1', [row.id]);
      await admin.query('DELETE FROM structures WHERE tenant_id = $1', [row.id]);
      await admin.query('DELETE FROM tenants WHERE id = $1', [row.id]);
    }
  }

  const t1 = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTDB', 'Tenant de test A', 'SN', 'XOF', 'essai') RETURNING id`
  );
  demoTenantId = t1.rows[0].id;
  const s1 = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'siege', 'Siège A') RETURNING id`,
    [demoTenantId]
  );
  demoStructureId = s1.rows[0].id;

  // Tenant B (isolé, supprimé en afterAll)
  const t2 = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTDB2', 'Tenant de test B', 'SN', 'XOF', 'essai') RETURNING id`
  );
  testTenantId = t2.rows[0].id;
  const s2 = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name) VALUES ($1, 'agence', 'Agence B') RETURNING id`,
    [testTenantId]
  );
  testStructureId = s2.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    // Nettoyage ciblé : UNIQUEMENT les lignes créées par ce test.
    await admin.query(`DELETE FROM clients WHERE last_name IN ('Client B', 'Intrus')`);
    await admin.query(`DELETE FROM structures WHERE id = $1`, [testStructureId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1`, [testTenantId]);
    await admin.query(`DELETE FROM structures WHERE id = $1`, [demoStructureId]);
    await admin.query(`DELETE FROM tenants WHERE id = $1`, [demoTenantId]);
  } finally {
    await admin.end();
    await appClient.end();
  }
});

it('la base de test est disponible (échec visible si PostgreSQL absent)', () => {
  expect(reachable).toBe(true);
});

describe('Connexion Drizzle (base asuka)', () => {
  it('requête typée dans une transaction scopée au tenant A', async () => {
    if (!reachable) return;
    // Même patron que le middleware : transaction + app_set_current_tenant,
    // Db Drizzle liée à CETTE connexion (getDb() fait pareil côté requête HTTP).
    const client = await pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT app_set_current_tenant($1)', [demoTenantId]);
    const scoped = drizzle(client, { schema });
    const rows = await scoped.select().from(tenants);
    await client.query('ROLLBACK');
    client.release();
    expect(rows.some(t => t.code === 'TESTDB')).toBe(true);
  });
});

describe('Isolation multi-tenant (RLS — rôle asuka_app)', () => {
  it('sans tenant défini : aucune ligne visible', async () => {
    if (!reachable) return;
    const res = await appClient.query<{ n: number }>('SELECT count(*)::int AS n FROM tenants');
    expect(res.rows[0].n).toBe(0);
  });

  it('app_require_tenant() lève une erreur sans tenant', async () => {
    if (!reachable) return;
    await expect(appClient.query('SELECT app_require_tenant()')).rejects.toThrow();
  });

  it('le tenant A ne voit pas les données du tenant B (lecture)', async () => {
    if (!reachable) return;
    await asTenant(appClient, testTenantId, async () => {
      await appClient.query(
        `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Client B')`,
        [testTenantId, testStructureId]
      );
    });
    await asTenant(appClient, demoTenantId, async () => {
      const res = await appClient.query<{ n: number }>('SELECT count(*)::int AS n FROM clients');
      expect(res.rows[0].n).toBe(0); // 0 client de B visible depuis A
    });
  });

  it('écriture dans un autre tenant refusée (WITH CHECK)', async () => {
    if (!reachable) return;
    await expect(
      asTenant(appClient, demoTenantId, async () => {
        await appClient.query(
          `INSERT INTO clients (tenant_id, structure_id, last_name) VALUES ($1, $2, 'Intrus')`,
          [testTenantId, testStructureId] // tenant B depuis une session A
        );
      })
    ).rejects.toThrow();
  });
});
