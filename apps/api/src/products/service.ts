// Service Produits (SP18-T2 — US-P-15, 18) : catalogue de l'opérateur depuis
// le portail self-service.
//
// HYBRIDE Drizzle/Prisma :
//  - CRUD typé : Prisma (prisma.product.findMany, prisma.product.create, etc.)
//  - SQL functions RLS : Drizzle (getDb().execute(sql`...`))
//    car PrismaPg a son propre pool qui ne voit pas le RLS.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';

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

async function toView(product: {
  id: string;
  code: string;
  name: string;
  type: string;
  currencies: string[];
  status: string;
  version: number;
}): Promise<ProductView> {
  const prisma = getPrisma();
  const [params, fees] = await Promise.all([
    prisma.productParameter.findMany({
      where: { productId: product.id },
      select: { key: true, value: true },
    }),
    prisma.productFee.findMany({
      where: { productId: product.id },
      select: { feeType: true, mode: true, value: true, imputation: true },
    }),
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
      value: String(f.value),
      imputation: f.imputation,
    })),
  };
}

export async function listProducts(): Promise<ProductView[]> {
  const prisma = getPrisma();
  const rows = await prisma.product.findMany({
    orderBy: { createdAt: 'asc' },
  });
  return Promise.all(rows.map(toView));
}

export async function getProduct(productId: string): Promise<ProductView> {
  const prisma = getPrisma();
  const row = await prisma.product.findFirst({
    where: { id: productId },
  });
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  return toView(row);
}

export async function createProduct(_actor: string, input: ProductInput): Promise<ProductView> {
  const prisma = getPrisma();
  const db = getDb();
  if (!input.code || !input.name) throw new HttpError('code et name sont requis.', 400, 'bad_request');
  if (!VALID_TYPES.has(input.type)) {
    throw new HttpError(`Type de produit invalide : ${input.type}`, 400, 'bad_request');
  }
  // SQL function RLS — doit passer par Drizzle (PoolClient avec RLS)
  const tenantId = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

  let inserted;
  try {
    inserted = await prisma.product.create({
      data: {
        tenantId,
        code: input.code.toUpperCase(),
        name: input.name,
        type: input.type as never,
        currencies: input.currencies ?? ['XOF'],
        status: 'actif',
        version: 1,
      },
      select: { id: true },
    });
  } catch (err: unknown) {
    if (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'P2002') {
      throw new HttpError(`Code produit déjà utilisé : ${input.code.toUpperCase()}`, 409, 'conflict');
    }
    throw err;
  }

  const productId = inserted.id;
  if (input.parameters && Object.keys(input.parameters).length > 0) {
    await prisma.productParameter.createMany({
      data: Object.entries(input.parameters).map(([key, value]) => ({
        productId,
        key,
        value: value as never,
      })),
    });
  }
  if (input.fees && input.fees.length > 0) {
    await prisma.productFee.createMany({
      data: input.fees.map(f => ({
        productId,
        feeType: f.feeType,
        mode: f.mode ?? 'forfait',
        value: String(f.value),
        imputation: f.imputation ?? 'client',
      })),
    });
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
  const prisma = getPrisma();
  const row = await prisma.product.findFirst({ where: { id: productId } });
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  if (row.status !== 'actif') {
    throw new HttpError('Un produit suspendu ou archivé ne peut pas être modifié.', 409, 'conflict');
  }

  const nextVersion = row.version + 1;
  await prisma.product.update({
    where: { id: productId },
    data: {
      name: input.name ?? row.name,
      currencies: input.currencies ?? row.currencies,
      version: nextVersion,
      updatedAt: new Date(),
    },
  });

  if (input.parameters) {
    for (const [key, value] of Object.entries(input.parameters)) {
      await prisma.productParameter.upsert({
        where: { productId_key: { productId, key } },
        create: { productId, key, value: value as never },
        update: { value: value as never },
      });
    }
  }
  if (input.fees) {
    for (const f of input.fees) {
      await prisma.productFee.upsert({
        where: { productId_feeType: { productId, feeType: f.feeType } },
        create: {
          productId,
          feeType: f.feeType,
          mode: f.mode ?? 'forfait',
          value: String(f.value),
          imputation: f.imputation ?? 'client',
        },
        update: {
          mode: f.mode ?? 'forfait',
          value: String(f.value),
          imputation: f.imputation ?? 'client',
        },
      });
    }
  }

  const afterProduct = await prisma.product.findFirst({ where: { id: productId } });
  const after = await toView(afterProduct!);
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
  const prisma = getPrisma();
  const row = await prisma.product.findFirst({ where: { id: productId } });
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');

  await prisma.product.update({
    where: { id: productId },
    data: { status, updatedAt: new Date() },
  });

  await auditWrite({
    action: 'products.status_updated',
    entityType: 'products',
    entityId: productId,
    before: { status: row.status },
    after: { status },
  });

  return getProduct(productId);
}
