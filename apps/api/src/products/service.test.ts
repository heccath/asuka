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
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { createProduct, listProducts, setProductStatus, updateProduct } from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let userId: string;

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

  // Opérateur unique : purge globale (produits est un référentiel préservé,
  // on purge donc explicitement les produits de test dont le code est unique).
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE code LIKE 'PR-%')`
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE code LIKE 'PR-%')`
  );
  await admin.query(`DELETE FROM products WHERE code LIKE 'PR-%'`);

  structureId = await createStructureRow(admin, 'Siège Produits', 'siege', undefined, 'Dakar');
  userId = await createUser(admin, 'produits@test.test', 'hash', structureId);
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

describe('produits du portail (SP18-T2)', () => {
  it.skipIf(!reachable)('crée un produit complet version 1 (US-P-15)', async () => {
    let product!: Awaited<ReturnType<typeof createProduct>>;
    await asRequest({ structureId, userId }, async () => {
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
      asRequest({ structureId, userId }, async () => {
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
    await asRequest({ structureId, userId }, async () => {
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
    await asRequest({ structureId, userId }, async () => {
      const list = await listProducts();
      productId = list.find(p => p.code === 'PR-CREDIT')!.id;
      await setProductStatus(userId, productId, 'suspendu');
    });
    await expect(
      asRequest({ structureId, userId }, async () => {
        await updateProduct(userId, productId, { name: 'Interdit' });
      })
    ).rejects.toThrow(/suspendu/);
  });

  it.skipIf(!reachable)('liste le catalogue (US-P-15)', async () => {
    let list!: Awaited<ReturnType<typeof listProducts>>;
    await asRequest({ structureId, userId }, async () => {
      list = await listProducts();
    });
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.find(p => p.code === 'PR-CREDIT')?.status).toBe('suspendu');
  });
});
