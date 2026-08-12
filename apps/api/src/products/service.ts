// Service Produits (SP18-T2 — US-P-15, 18) : catalogue de l'opérateur depuis
// le portail self-service.
//  - listProducts : produits + paramètres + frais (vue complète) ;
//  - createProduct : création complète (paramètres, frais, version 1) ;
//  - updateProduct : modification → incrémente la version (versionnage,
//    products.md §9.1) + trace before/after ;
//  - setProductStatus : activer / suspendre / archiver — un produit suspendu
//    n'est plus proposable, les contrats en cours restent gérés normalement.
// Requêtes scopées RLS tenant (getDb) — l'opérateur ne voit que ses produits.
import { eq, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { productFees, productParameters, products, productType } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

type ProductType = (typeof productType.enumValues)[number];

export interface ProductView {
  id: string;
  code: string;
  name: string;
  type: string;
  currencies: string[];
  status: string;
  version: number;
  parameters: Record<string, unknown>;
  fees: { feeType: string; mode: string; value: string; imputation: string }[];
}

export interface ProductInput {
  code: string;
  name: string;
  type: string;
  currencies?: string[];
  parameters?: Record<string, unknown>;
  fees?: { feeType: string; mode?: string; value: number; imputation?: string }[];
}

const VALID_TYPES = new Set([
  'credit_individuel',
  'credit_groupe',
  'credit_micro_entreprise',
  'epargne',
  'tontine',
  'compose',
]);

async function toView(product: typeof products.$inferSelect): Promise<ProductView> {
  const db = getDb();
  const [params, fees] = await Promise.all([
    db
      .select({ key: productParameters.key, value: productParameters.value })
      .from(productParameters)
      .where(eq(productParameters.productId, product.id)),
    db
      .select({
        feeType: productFees.feeType,
        mode: productFees.mode,
        value: productFees.value,
        imputation: productFees.imputation,
      })
      .from(productFees)
      .where(eq(productFees.productId, product.id)),
  ]);
  const parameters: Record<string, unknown> = {};
  for (const p of params) parameters[p.key] = p.value;
  return {
    id: product.id,
    code: product.code,
    name: product.name,
    type: product.type,
    currencies: product.currencies,
    status: product.status,
    version: product.version,
    parameters,
    fees: fees.map(f => ({
      feeType: f.feeType,
      mode: f.mode,
      value: f.value,
      imputation: f.imputation,
    })),
  };
}

export async function listProducts(): Promise<ProductView[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(products)
    .orderBy(products.createdAt);
  return Promise.all(rows.map(toView));
}

export async function getProduct(productId: string): Promise<ProductView> {
  const db = getDb();
  const row = await db
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  return toView(row);
}

export async function createProduct(_actor: string, input: ProductInput): Promise<ProductView> {
  const db = getDb();
  if (!input.code || !input.name) throw new HttpError('code et name sont requis.', 400, 'bad_request');
  if (!VALID_TYPES.has(input.type)) {
    throw new HttpError(`Type de produit invalide : ${input.type}`, 400, 'bad_request');
  }
  const tenantId = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

  const inserted = await db
    .insert(products)
    .values({
      tenantId,
      code: input.code.toUpperCase(),
      name: input.name,
      type: input.type as ProductType,
      currencies: input.currencies ?? ['XOF'],
      status: 'actif',
      version: 1,
    })
    .returning({ id: products.id })
    .catch(err => {
      const cause = err as { cause?: { code?: string } };
      if (cause.cause?.code === '23505') {
        throw new HttpError(`Code produit déjà utilisé : ${input.code.toUpperCase()}`, 409, 'conflict');
      }
      throw err;
    });

  const productId = inserted[0].id;
  if (input.parameters && Object.keys(input.parameters).length > 0) {
    await db.insert(productParameters).values(
      Object.entries(input.parameters).map(([key, value]) => ({ productId, key, value }))
    );
  }
  if (input.fees && input.fees.length > 0) {
    await db.insert(productFees).values(
      input.fees.map(f => ({
        productId,
        feeType: f.feeType,
        mode: f.mode ?? 'forfait',
        value: String(f.value),
        imputation: f.imputation ?? 'client',
      }))
    );
  }

  await auditWrite({
    action: 'products.created',
    entityType: 'products',
    entityId: productId,
    after: { code: input.code.toUpperCase(), name: input.name, type: input.type, version: 1 },
  });

  return getProduct(productId);
}

export async function updateProduct(_actor: string, productId: string, input: Partial<ProductInput>): Promise<ProductView> {
  const db = getDb();
  const row = await db
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  if (row.status !== 'actif') {
    throw new HttpError('Un produit suspendu ou archivé ne peut pas être modifié.', 409, 'conflict');
  }

  const nextVersion = row.version + 1;
  await db
    .update(products)
    .set({
      name: input.name ?? row.name,
      currencies: input.currencies ?? row.currencies,
      version: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId));

  if (input.parameters) {
    for (const [key, value] of Object.entries(input.parameters)) {
      await db
        .insert(productParameters)
        .values({ productId, key, value })
        .onConflictDoUpdate({
          target: [productParameters.productId, productParameters.key],
          set: { value },
        });
    }
  }
  if (input.fees) {
    for (const f of input.fees) {
      await db
        .insert(productFees)
        .values({
          productId,
          feeType: f.feeType,
          mode: f.mode ?? 'forfait',
          value: String(f.value),
          imputation: f.imputation ?? 'client',
        })
        .onConflictDoUpdate({
          target: [productFees.productId, productFees.feeType],
          set: { mode: f.mode ?? 'forfait', value: String(f.value), imputation: f.imputation ?? 'client' },
        });
    }
  }

  const after = await toView(await db.select().from(products).where(eq(products.id, productId)).then(r => r[0]));
  await auditWrite({
    action: 'products.updated',
    entityType: 'products',
    entityId: productId,
    before: { version: row.version },
    after: { version: nextVersion, name: after.name },
  });

  return after;
}

export async function setProductStatus(_actor: string, productId: string, status: 'actif' | 'suspendu' | 'archive'): Promise<ProductView> {
  const db = getDb();
  const row = await db
    .select()
    .from(products)
    .where(eq(products.id, productId))
    .limit(1)
    .then(r => r[0]);
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');

  await db
    .update(products)
    .set({ status, updatedAt: new Date() })
    .where(eq(products.id, productId));

  await auditWrite({
    action: 'products.status_updated',
    entityType: 'products',
    entityId: productId,
    before: { status: row.status },
    after: { status },
  });

  return getProduct(productId);
}
