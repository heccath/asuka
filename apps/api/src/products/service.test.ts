// Tests d'intégration Produits du portail (SP18-T2 — US-P-15).
// S'exécutent sur la base locale asuka.
// Scénario : tenant TESTPR, structure siège, opérateur.
// Vérifie :
//  1. createProduct : version 1, paramètres + frais persistés (US-P-15) ;
//  2. code produit dupliqué → 409 ;
//  3. updateProduct : incrémente la version + upsert paramètres (versionnage) ;
//  4. setProductStatus : un produit suspendu n'est plus modifiable ;
//  5. listProducts : catalogue complet.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';

import { createProduct, listProducts, setProductStatus, updateProduct } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let structureId: string;
let userId: string;

async function asRequest(
  ctx: { tenantId: string; structureId: string; userId: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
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

async function cleanupTenant(id: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM products WHERE tenant_id = $1::uuid`, [id]);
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTPR'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTPR', 'Tenant Produits', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone)
     VALUES ($1, 'siege', 'Siège Produits', 'Dakar') RETURNING id`,
    [tenantId]
  );
  structureId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'produits@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, structureId]
  );
  userId = u.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await cleanupTenant(tenantId);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('produits du portail (SP18-T2)', () => {
  it.skipIf(!reachable)('crée un produit complet version 1 (US-P-15)', async () => {
    let product!: Awaited<ReturnType<typeof createProduct>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      product = await createProduct(userId, {
        code: 'PR-CREDIT',
        name: 'Crédit Portail',
        type: 'credit_individuel',
        currencies: ['XOF'],
        parameters: { montant_max: { v: 2000000 }, taux: { mode: 'degressif', valeur: 20 } },
        fees: [{ feeType: 'dossier', mode: 'pourcentage', value: 2, imputation: 'client' }],
      });
    });
    expect(product.version).toBe(1);
    expect(product.status).toBe('actif');
    expect(product.parameters.montant_max).toEqual({ v: 2000000 });
    expect(product.fees).toHaveLength(1);
    expect(product.fees[0].feeType).toBe('dossier');
  });

  it.skipIf(!reachable)('refuse un code produit dupliqué (US-P-15)', async () => {
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await createProduct(userId, {
          code: 'PR-CREDIT',
          name: 'Doublon',
          type: 'epargne',
        });
      })
    ).rejects.toThrow(/déjà utilisé/);
  });

  it.skipIf(!reachable)('modifie et incrémente la version (versionnage)', async () => {
    let product!: Awaited<ReturnType<typeof updateProduct>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      const list = await listProducts();
      const existing = list.find(p => p.code === 'PR-CREDIT')!;
      product = await updateProduct(userId, existing.id, {
        name: 'Crédit Portail V2',
        parameters: { montant_max: { v: 2500000 } },
        fees: [{ feeType: 'assurance', mode: 'pourcentage', value: 1, imputation: 'client' }],
      });
    });
    expect(product.version).toBe(2);
    expect(product.name).toBe('Crédit Portail V2');
    expect(product.parameters.montant_max).toEqual({ v: 2500000 });
    expect(product.fees.map(f => f.feeType).sort()).toEqual(['assurance', 'dossier']);
  });

  it.skipIf(!reachable)('un produit suspendu n’est plus modifiable (US-P-15)', async () => {
    let productId!: string;
    await asRequest({ tenantId, structureId, userId }, async () => {
      const list = await listProducts();
      productId = list.find(p => p.code === 'PR-CREDIT')!.id;
      await setProductStatus(userId, productId, 'suspendu');
    });
    await expect(
      asRequest({ tenantId, structureId, userId }, async () => {
        await updateProduct(userId, productId, { name: 'Interdit' });
      })
    ).rejects.toThrow(/suspendu/);
  });

  it.skipIf(!reachable)('liste le catalogue (US-P-15)', async () => {
    let list!: Awaited<ReturnType<typeof listProducts>>;
    await asRequest({ tenantId, structureId, userId }, async () => {
      list = await listProducts();
    });
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.find(p => p.code === 'PR-CREDIT')?.status).toBe('suspendu');
  });
});
