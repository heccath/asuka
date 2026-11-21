// Tests d'intégration — versionnage réel des produits (D9), base réelle.
//   1. création = version 1 avec snapshot (paramètres + frais + métadonnées) ;
//   2. chaque modification écrit un snapshot ; les anciens restent INTACTS ;
//   3. snapshots immuables (UPDATE refusé par trigger) ;
//   4. version épinglée sur demandes et contrats (défaut = version courante) :
//      un changement de taux ne modifie pas le contrat en cours ;
//   5. comparaison entre deux versions ; routes GET /versions.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';

import { ProductsController } from './products.controller.js';
import { createProduct, updateProduct, type ProductView } from './service.js';
import { getProductSnapshot } from './versions.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let structureId: string;
let userId: string;
let readerId: string;
let product: ProductView;
let clientId: string;

const controller = new ProductsController();

function req(id: string): Request {
  return { auth: { sub: id } } as unknown as Request;
}

async function asRequest<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [structureId]);
  await client.query('SELECT app_set_current_user($1)', [id]);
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
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });

  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(`DELETE FROM products WHERE code LIKE 'VR-%'`);

  structureId = await createStructureRow(admin, 'Siège Versions', 'siege', undefined, 'Dakar');
  userId = await createUser(admin, 'versions@test.test', 'hash', structureId);
  readerId = await createUser(admin, 'versions-lecteur@test.test', 'hash', structureId);
  const role = await createTestRole(admin, 'versions_cfg', 'Config produits', {
    permissions: [
      { module: 'parametrage', action: 'lire' },
      { module: 'parametrage', action: 'configurer' },
    ],
  });
  await assignRole(admin, userId, role);
  const roleLec = await createTestRole(admin, 'versions_lec', 'Lecteur produits', {
    permissions: [{ module: 'parametrage', action: 'lire' }],
  });
  await assignRole(admin, readerId, roleLec);

  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, last_name, first_name, phone, status)
     VALUES ($1, 'Client', 'Versions', '77 111 22 33', 'client') RETURNING id`,
    [structureId]
  );
  clientId = c.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
    await admin.query(`DELETE FROM products WHERE code LIKE 'VR-%'`);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('versionnage des produits (D9)', () => {
  it.skipIf(!reachable)('la création écrit la version 1 avec son snapshot complet', async () => {
    product = await asRequest(userId, () =>
      createProduct(userId, {
        code: 'VR-CREDIT',
        name: 'Crédit versionné',
        type: 'credit_individuel',
        parameters: { taux: { mode: 'degressif', valeur: 20 }, montant_max: { v: 1000000 } },
        fees: [{ feeType: 'dossier', mode: 'pourcentage', value: 2 }],
        reason: 'Lancement',
      })
    );
    const v1 = await asRequest(userId, () => getProductSnapshot(product.id, 1));
    expect(v1.reason).toBe('Lancement');
    expect(v1.createdBy).toBe(userId);
    expect(v1.reconstituted).toBe(false);
    expect(v1.snapshot.name).toBe('Crédit versionné');
    expect(v1.snapshot.parameters.taux).toEqual({ mode: 'degressif', valeur: 20 });
    expect(v1.snapshot.fees).toEqual([
      { feeType: 'dossier', mode: 'pourcentage', value: '2.00', imputation: 'client' },
    ]);
  });

  it.skipIf(!reachable)(
    'une demande et un contrat sont épinglés sur la version courante',
    async () => {
      const app = await admin.query<{ id: string; product_version: number }>(
        `INSERT INTO loan_applications (client_id, product_id, amount_requested, duration)
       VALUES ($1, $2, 500000, 12) RETURNING id, product_version`,
        [clientId, product.id]
      );
      expect(app.rows[0].product_version).toBe(1);
      const ct = await admin.query<{ id: string; product_version: number }>(
        `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, amount, interest_rate)
       VALUES ($1, $2, $3, 'VR-CT-1', 'credit', 500000, 20) RETURNING id, product_version`,
        [clientId, product.id, structureId]
      );
      expect(ct.rows[0].product_version).toBe(1);
    }
  );

  it.skipIf(!reachable)(
    'une modification crée la version 2 sans toucher à la version 1',
    async () => {
      const updated = await asRequest(userId, () =>
        updateProduct(userId, product.id, {
          parameters: { taux: { mode: 'degressif', valeur: 26 } },
          fees: [{ feeType: 'assurance', mode: 'pourcentage', value: 1 }],
          reason: 'Hausse du taux directeur',
        })
      );
      expect(updated.version).toBe(2);
      // Régression : les autres paramètres ne sont plus écrasés par la valeur modifiée.
      expect(updated.parameters.montant_max).toEqual({ v: 1000000 });

      const v1 = await asRequest(userId, () => getProductSnapshot(product.id, 1));
      const v2 = await asRequest(userId, () => getProductSnapshot(product.id, 2));
      expect(v1.snapshot.parameters.taux).toEqual({ mode: 'degressif', valeur: 20 });
      expect(v1.snapshot.fees).toHaveLength(1);
      expect(v2.snapshot.parameters.taux).toEqual({ mode: 'degressif', valeur: 26 });
      expect(v2.snapshot.fees.map(f => f.feeType)).toEqual(['assurance', 'dossier']);
      expect(v2.reason).toBe('Hausse du taux directeur');
    }
  );

  it.skipIf(!reachable)(
    'le contrat en cours reste sur la version 1 : son taux ne bouge pas',
    async () => {
      const ct = await admin.query<{ product_version: number; product_id: string }>(
        `SELECT product_version, product_id FROM contracts WHERE contract_no = 'VR-CT-1'`
      );
      expect(ct.rows[0].product_version).toBe(1);
      const pinned = await asRequest(userId, () =>
        getProductSnapshot(ct.rows[0].product_id, ct.rows[0].product_version)
      );
      expect((pinned.snapshot.parameters.taux as { valeur: number }).valeur).toBe(20);

      // Un contrat créé après la modification est épinglé sur la version 2.
      const next = await admin.query<{ product_version: number }>(
        `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, amount)
       VALUES ($1, $2, $3, 'VR-CT-2', 'credit', 100000) RETURNING product_version`,
        [clientId, product.id, structureId]
      );
      expect(next.rows[0].product_version).toBe(2);
    }
  );

  it.skipIf(!reachable)('un snapshot est immuable', async () => {
    await expect(
      admin.query(`UPDATE product_versions SET reason = 'trafiqué' WHERE product_id = $1`, [
        product.id,
      ])
    ).rejects.toThrow(/immuable/);
    // Le rôle applicatif n'a ni UPDATE ni DELETE.
    await expect(
      appPool.query(`DELETE FROM product_versions WHERE product_id = $1`, [product.id])
    ).rejects.toThrow(/permission denied/);
  });

  it.skipIf(!reachable)('GET /versions, /versions/:n et /versions/compare', async () => {
    const list = (await asRequest(readerId, () =>
      controller.versions(req(readerId), product.id)
    )) as {
      versions: { version: number }[];
    };
    expect(list.versions.map(v => v.version)).toEqual([2, 1]);

    const one = (await asRequest(readerId, () =>
      controller.version(req(readerId), product.id, '1')
    )) as { version: { version: number } };
    expect(one.version.version).toBe(1);

    await expect(
      asRequest(readerId, () => controller.version(req(readerId), product.id, '9'))
    ).rejects.toThrow(/introuvable/);
    await expect(
      asRequest(readerId, () => controller.version(req(readerId), product.id, 'abc'))
    ).rejects.toThrow(/invalide/);

    const cmp = (await asRequest(readerId, () =>
      controller.compare(req(readerId), product.id, '1', '2')
    )) as {
      comparison: {
        changes: { path: string; kind: string; before: unknown; after: unknown }[];
      };
    };
    const byPath = Object.fromEntries(cmp.comparison.changes.map(c => [c.path, c]));
    expect(byPath['parameters.taux']).toMatchObject({
      kind: 'modifie',
      before: { mode: 'degressif', valeur: 20 },
      after: { mode: 'degressif', valeur: 26 },
    });
    expect(byPath['fees.assurance'].kind).toBe('ajoute');
    expect(byPath['parameters.montant_max']).toBeUndefined();
    expect(byPath['fees.dossier']).toBeUndefined();
  });

  it.skipIf(!reachable)(
    'un produit antérieur au versionnage est figé avant sa première modification',
    async () => {
      const legacy = await admin.query<{ id: string }>(
        `INSERT INTO products (code, name, type, status, version)
       VALUES ('VR-LEGACY', 'Ancien produit', 'epargne', 'actif', 4) RETURNING id`
      );
      const id = legacy.rows[0].id;
      // Sans snapshot : la lecture de la version courante est reconstituée.
      const live = await asRequest(userId, () => getProductSnapshot(id, 4));
      expect(live.reconstituted).toBe(true);

      await asRequest(userId, () => updateProduct(userId, id, { name: 'Ancien produit V5' }));
      const v4 = await asRequest(userId, () => getProductSnapshot(id, 4));
      const v5 = await asRequest(userId, () => getProductSnapshot(id, 5));
      expect(v4.snapshot.name).toBe('Ancien produit');
      expect(v4.reconstituted).toBe(false);
      expect(v5.snapshot.name).toBe('Ancien produit V5');
    }
  );

  it.skipIf(!reachable)(
    'modification refusée sans permission configurer (contrôleur)',
    async () => {
      await expect(
        asRequest(readerId, () => controller.update(req(readerId), product.id, { name: 'X' }))
      ).rejects.toThrow(/Permission parametrage.configurer requise/);
    }
  );
});
