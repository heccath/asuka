// Service Produits (SP18-T2 — US-P-15, 18) : catalogue de l'opérateur depuis
// le portail self-service.
// Drizzle via getDb() pour toutes les opérations — Prisma hors transaction RLS
// bloque les INSERT/UPDATE sur les tables scopées tenant (42501).
import { and, eq } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { productFees, productParameters, products } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import { ensureSnapshot, recordVersion } from './versions.js';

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
  /** Motif de la version (D9) : tracé dans l'historique des versions. */
  reason?: string;
}

const VALID_TYPES = new Set([
  'credit_individuel',
  'credit_groupe',
  'credit_micro_entreprise',
  'epargne',
  'tontine',
  'compose',
]);

export async function listProducts(): Promise<ProductView[]> {
  const db = getDb();
  const rows = await db.select().from(products);
  const views: ProductView[] = [];
  for (const row of rows) {
    const params = await db
      .select()
      .from(productParameters)
      .where(eq(productParameters.productId, row.id));
    const fees = await db.select().from(productFees).where(eq(productFees.productId, row.id));
    const parameters: Record<string, unknown> = {};
    for (const p of params) parameters[p.key] = p.value;
    views.push({
      id: row.id,
      code: row.code,
      name: row.name,
      type: row.type,
      currencies: row.currencies,
      status: row.status,
      version: row.version,
      parameters,
      fees: fees.map(f => ({
        feeType: f.feeType,
        mode: f.mode,
        value: String(f.value),
        imputation: f.imputation,
      })),
    });
  }
  return views;
}

export async function getProduct(productId: string): Promise<ProductView> {
  const db = getDb();
  const rows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  const row = rows[0];
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  const params = await db
    .select()
    .from(productParameters)
    .where(eq(productParameters.productId, row.id));
  const fees = await db.select().from(productFees).where(eq(productFees.productId, row.id));
  const parameters: Record<string, unknown> = {};
  for (const p of params) parameters[p.key] = p.value;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    type: row.type,
    currencies: row.currencies,
    status: row.status,
    version: row.version,
    parameters,
    fees: fees.map(f => ({
      feeType: f.feeType,
      mode: f.mode,
      value: String(f.value),
      imputation: f.imputation,
    })),
  };
}

export async function createProduct(actor: string, input: ProductInput): Promise<ProductView> {
  const db = getDb();
  if (!input.code || !input.name)
    throw new HttpError('code et name sont requis.', 400, 'bad_request');
  if (!VALID_TYPES.has(input.type)) {
    throw new HttpError(`Type de produit invalide : ${input.type}`, 400, 'bad_request');
  }

  const codeUpper = input.code.toUpperCase();
  const existing = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.code, codeUpper))
    .limit(1);
  if (existing[0]) throw new HttpError(`Code produit déjà utilisé : ${codeUpper}`, 409, 'conflict');

  const inserted = await db
    .insert(products)
    .values({
      code: codeUpper,
      name: input.name,
      type: input.type as
        | 'credit_individuel'
        | 'credit_groupe'
        | 'credit_micro_entreprise'
        | 'epargne'
        | 'tontine'
        | 'compose',
      currencies: input.currencies ?? ['XOF'],
      status: 'actif',
      version: 1,
    })
    .returning();
  const productId = inserted[0].id;

  if (input.parameters && Object.keys(input.parameters).length > 0) {
    await db.insert(productParameters).values(
      Object.entries(input.parameters).map(([key, value]) => ({
        productId,
        key,
        value: value as never,
      }))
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

  await recordVersion(productId, 1, actor, input.reason?.trim() || 'Création du produit');

  await auditWrite({
    action: 'products.created',
    entityType: 'products',
    entityId: productId,
    after: { code: codeUpper, name: input.name, type: input.type, version: 1 },
  });

  return getProduct(productId);
}

export async function updateProduct(
  actor: string,
  productId: string,
  input: Partial<ProductInput>
): Promise<ProductView> {
  const db = getDb();
  const rows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  const row = rows[0];
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  if (row.status !== 'actif') {
    throw new HttpError(
      'Un produit suspendu ou archivé ne peut pas être modifié.',
      409,
      'conflict'
    );
  }

  // Produit antérieur à la migration 0095 : on fige d'abord l'état courant.
  await ensureSnapshot(row.id, row.version);

  const nextVersion = row.version + 1;
  await db
    .update(products)
    .set({
      ...(input.name ? { name: input.name } : {}),
      ...(input.currencies ? { currencies: input.currencies } : {}),
      version: nextVersion,
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId));

  if (input.parameters) {
    for (const [key, value] of Object.entries(input.parameters)) {
      const existing = await db
        .select()
        .from(productParameters)
        .where(eq(productParameters.productId, productId));
      const found = existing.find(p => p.key === key);
      if (found) {
        await db
          .update(productParameters)
          .set({ value: value as never })
          .where(and(eq(productParameters.productId, productId), eq(productParameters.key, key)));
      } else {
        await db.insert(productParameters).values({ productId, key, value: value as never });
      }
    }
  }
  if (input.fees) {
    for (const f of input.fees) {
      // ⚠️ Le `WHERE` doit porter `feeType` ET `productId`.
      // Sans `feeType`, chaque itération réécrivait TOUS les frais du produit
      // avec les valeurs du frais courant : sur un produit à 2 frais, les deux
      // finissaient avec les mêmes mode/value/imputation, et le frais
      // demandé qui n'existait pas encore n'était jamais inséré.
      // (product_fees a une contrainte UNIQUE (product_id, fee_type).)
      const updated = await db
        .update(productFees)
        .set({
          mode: f.mode ?? 'forfait',
          value: String(f.value),
          imputation: f.imputation ?? 'client',
        })
        .where(and(eq(productFees.productId, productId), eq(productFees.feeType, f.feeType)))
        .returning({ id: productFees.id });

      if (updated.length === 0) {
        // Le type de frais est nouveau pour ce produit : on l'ajoute.
        await db.insert(productFees).values({
          productId,
          feeType: f.feeType,
          mode: f.mode ?? 'forfait',
          value: String(f.value),
          imputation: f.imputation ?? 'client',
        });
      }
    }
  }

  await recordVersion(productId, nextVersion, actor, input.reason?.trim() || null);

  await auditWrite({
    action: 'products.updated',
    entityType: 'products',
    entityId: productId,
    before: { version: row.version },
    after: { version: nextVersion, name: input.name ?? row.name, reason: input.reason ?? null },
  });

  return getProduct(productId);
}

export async function setProductStatus(
  _actor: string,
  productId: string,
  status: 'actif' | 'suspendu' | 'archive'
): Promise<ProductView> {
  const db = getDb();
  const rows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  const row = rows[0];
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
