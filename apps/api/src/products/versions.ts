// Versionnage réel des produits (plan de finalisation D9, migration 0095).
//
// Chaque création / modification de produit écrit un SNAPSHOT IMMUABLE
// (paramètres + frais + métadonnées) dans `product_versions`. La version du
// produit est ÉPINGLÉE sur les demandes et les contrats (`product_version`) :
// tout calcul sur un dossier existant doit lire `getProductSnapshot(productId,
// version)` avec la version du dossier, jamais l'état courant du produit.
import { and, desc, eq } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { productFees, productParameters, products, productVersions } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

export interface ProductSnapshot {
  code: string;
  name: string;
  type: string;
  currencies: string[];
  status: string;
  parameters: Record<string, unknown>;
  fees: { feeType: string; mode: string; value: string; imputation: string }[];
}

export interface ProductVersionView {
  productId: string;
  version: number;
  reason: string | null;
  createdBy: string | null;
  createdAt: string;
  /** Vrai si le snapshot est reconstitué depuis l'état courant (produit antérieur à 0095). */
  reconstituted: boolean;
  snapshot: ProductSnapshot;
}

export interface ProductChange {
  path: string;
  kind: 'ajoute' | 'supprime' | 'modifie';
  before: unknown;
  after: unknown;
}

export interface ProductComparison {
  productId: string;
  from: ProductVersionView;
  to: ProductVersionView;
  changes: ProductChange[];
}

/** État courant du produit (paramètres + frais + métadonnées), sous forme de snapshot. */
async function buildSnapshot(productId: string): Promise<ProductSnapshot> {
  const db = getDb();
  const rows = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  const row = rows[0];
  if (!row) throw new HttpError('Produit introuvable.', 404, 'not_found');
  const params = await db
    .select()
    .from(productParameters)
    .where(eq(productParameters.productId, productId));
  const fees = await db.select().from(productFees).where(eq(productFees.productId, productId));
  const parameters: Record<string, unknown> = {};
  for (const p of params) parameters[p.key] = p.value;
  return {
    code: row.code,
    name: row.name,
    type: row.type,
    currencies: row.currencies,
    status: row.status,
    parameters,
    fees: fees
      .map(f => ({
        feeType: f.feeType,
        mode: f.mode,
        value: String(f.value),
        imputation: f.imputation,
      }))
      .sort((a, b) => a.feeType.localeCompare(b.feeType)),
  };
}

/** Écrit le snapshot de l'état courant sous le numéro de version donné. */
export async function recordVersion(
  productId: string,
  version: number,
  actor: string | null,
  reason: string | null
): Promise<void> {
  const db = getDb();
  await db.insert(productVersions).values({
    productId,
    version,
    snapshot: (await buildSnapshot(productId)) as never,
    reason,
    createdBy: actor,
  });
}

/** Fige la version courante si elle n'a pas de snapshot (produit antérieur à 0095). */
export async function ensureSnapshot(productId: string, version: number): Promise<void> {
  const db = getDb();
  const existing = await db
    .select({ id: productVersions.id })
    .from(productVersions)
    .where(and(eq(productVersions.productId, productId), eq(productVersions.version, version)))
    .limit(1);
  if (existing[0]) return;
  await recordVersion(
    productId,
    version,
    null,
    'Reconstitué avant modification (produit antérieur au versionnage)'
  );
}

function toView(row: typeof productVersions.$inferSelect): ProductVersionView {
  return {
    productId: row.productId,
    version: row.version,
    reason: row.reason,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    reconstituted: false,
    snapshot: row.snapshot as ProductSnapshot,
  };
}

async function liveView(productId: string, version: number, at: Date): Promise<ProductVersionView> {
  return {
    productId,
    version,
    reason: null,
    createdBy: null,
    createdAt: at.toISOString(),
    reconstituted: true,
    snapshot: await buildSnapshot(productId),
  };
}

/** Historique des versions d'un produit, de la plus récente à la plus ancienne. */
export async function listProductVersions(productId: string): Promise<ProductVersionView[]> {
  const db = getDb();
  const prod = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  if (!prod[0]) throw new HttpError('Produit introuvable.', 404, 'not_found');
  const rows = await db
    .select()
    .from(productVersions)
    .where(eq(productVersions.productId, productId))
    .orderBy(desc(productVersions.version));
  const views = rows.map(toView);
  // Produit sans snapshot de sa version courante (inséré hors API) : reconstitué.
  if (!views.some(v => v.version === prod[0].version)) {
    views.unshift(await liveView(prod[0].id, prod[0].version, prod[0].updatedAt));
  }
  return views;
}

/**
 * Snapshot IMMUABLE d'une version de produit. À utiliser pour tout calcul sur
 * un contrat ou une demande existante : passer `contracts.product_version` ou
 * `loan_applications.product_version`, jamais la version courante.
 */
export async function getProductSnapshot(
  productId: string,
  version: number
): Promise<ProductVersionView> {
  const db = getDb();
  const rows = await db
    .select()
    .from(productVersions)
    .where(and(eq(productVersions.productId, productId), eq(productVersions.version, version)))
    .limit(1);
  if (rows[0]) return toView(rows[0]);
  const prod = await db.select().from(products).where(eq(products.id, productId)).limit(1);
  if (!prod[0]) throw new HttpError('Produit introuvable.', 404, 'not_found');
  if (prod[0].version === version) return liveView(productId, version, prod[0].updatedAt);
  throw new HttpError(`Version ${version} introuvable pour ce produit.`, 404, 'not_found');
}

function jsonEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function diffMaps(
  prefix: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  out: ProductChange[]
): void {
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  for (const k of keys) {
    const path = `${prefix}.${k}`;
    if (k in before && !(k in after)) {
      out.push({ path, kind: 'supprime', before: before[k], after: null });
    } else if (!(k in before) && k in after) {
      out.push({ path, kind: 'ajoute', before: null, after: after[k] });
    } else if (!jsonEqual(before[k], after[k])) {
      out.push({ path, kind: 'modifie', before: before[k], after: after[k] });
    }
  }
}

function feeMap(fees: ProductSnapshot['fees']): Record<string, unknown> {
  return Object.fromEntries(
    fees.map(f => [f.feeType, { mode: f.mode, value: f.value, imputation: f.imputation }])
  );
}

/** Différences champ à champ entre deux snapshots (métadonnées, paramètres, frais). */
export function diffSnapshots(before: ProductSnapshot, after: ProductSnapshot): ProductChange[] {
  const out: ProductChange[] = [];
  for (const field of ['name', 'type', 'status'] as const) {
    if (before[field] !== after[field]) {
      out.push({ path: field, kind: 'modifie', before: before[field], after: after[field] });
    }
  }
  if (!jsonEqual([...before.currencies].sort(), [...after.currencies].sort())) {
    out.push({
      path: 'currencies',
      kind: 'modifie',
      before: before.currencies,
      after: after.currencies,
    });
  }
  diffMaps('parameters', before.parameters, after.parameters, out);
  diffMaps('fees', feeMap(before.fees), feeMap(after.fees), out);
  return out;
}

/** Compare deux versions d'un même produit (from → to). */
export async function compareProductVersions(
  productId: string,
  from: number,
  to: number
): Promise<ProductComparison> {
  const a = await getProductSnapshot(productId, from);
  const b = await getProductSnapshot(productId, to);
  return { productId, from: a, to: b, changes: diffSnapshots(a.snapshot, b.snapshot) };
}
