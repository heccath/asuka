// Client produits (Phase E) — branchement de /bo/parametrage sur l'API réelle
// /api/v1/products/* (products.controller.ts). Gates serveur :
// parametrage.lire (liste) / parametrage.configurer (créer, modifier, statut).
// Le mode démo ne passe pas par ce client (état local côté page).
import { apiFetch } from './api';

export interface ApiFee {
  feeType: string;
  mode: string;
  value: string;
  imputation: string;
}

export interface ApiProduct {
  id: string;
  code: string;
  name: string;
  type: string;
  currencies: string[];
  status: string;
  version: number;
  parameters: Record<string, unknown>;
  fees: ApiFee[];
}

export interface ProductCreateInput {
  code: string;
  name: string;
  type: string;
  parameters: Record<string, unknown>;
  reason?: string;
}

function parseParameters(parameters: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parameters)) {
    out[key] = typeof value === 'string' ? JSON.parse(value) : value;
  }
  return out;
}

/** Liste des produits de l'opérateur (RLS tenant). */
export async function fetchProducts(): Promise<ApiProduct[]> {
  const res = await apiFetch<{ products: ApiProduct[] }>('/api/v1/products');
  return res.products.map(p => ({ ...p, parameters: parseParameters(p.parameters) }));
}

export async function createProductApi(input: ProductCreateInput): Promise<ApiProduct> {
  const res = await apiFetch<{ product: ApiProduct }>('/api/v1/products', {
    method: 'POST',
    body: JSON.stringify({
      code: input.code,
      name: input.name,
      type: input.type,
      parameters: input.parameters,
      reason: input.reason,
    }),
  });
  return { ...res.product, parameters: parseParameters(res.product.parameters) };
}

export async function updateProductApi(
  id: string,
  input: { name?: string; parameters?: Record<string, unknown>; reason?: string }
): Promise<ApiProduct> {
  const res = await apiFetch<{ product: ApiProduct }>(`/api/v1/products/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return { ...res.product, parameters: parseParameters(res.product.parameters) };
}

export async function setProductStatusApi(id: string, status: string): Promise<ApiProduct> {
  const res = await apiFetch<{ product: ApiProduct }>(`/api/v1/products/${id}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return res.product;
}

// --- Versionnage réel (D9) : snapshots immuables, historique et comparaison ---

export interface ProductSnapshot {
  code: string;
  name: string;
  type: string;
  currencies: string[];
  status: string;
  parameters: Record<string, unknown>;
  fees: ApiFee[];
}

export interface ApiProductVersion {
  productId: string;
  version: number;
  reason: string | null;
  createdBy: string | null;
  createdAt: string;
  reconstituted: boolean;
  snapshot: ProductSnapshot;
}

export interface ApiProductChange {
  path: string;
  kind: 'ajoute' | 'supprime' | 'modifie';
  before: unknown;
  after: unknown;
}

export interface ApiProductComparison {
  from: ApiProductVersion;
  to: ApiProductVersion;
  changes: ApiProductChange[];
}

/** Historique des versions d'un produit, de la plus récente à la plus ancienne. */
export async function fetchProductVersions(id: string): Promise<ApiProductVersion[]> {
  const res = await apiFetch<{ versions: ApiProductVersion[] }>(`/api/v1/products/${id}/versions`);
  return res.versions;
}

/** Différences entre deux versions (from → to). */
export async function fetchProductComparison(
  id: string,
  from: number,
  to: number
): Promise<ApiProductComparison> {
  const res = await apiFetch<{ comparison: ApiProductComparison }>(
    `/api/v1/products/${id}/versions/compare?from=${from}&to=${to}`
  );
  return res.comparison;
}

const CHANGE_LABELS: Record<string, string> = {
  name: 'Nom',
  type: 'Type',
  status: 'Statut',
  currencies: 'Devises',
};

/** Libellé lisible du chemin d'un changement (`parameters.taux` → « Paramètre taux »). */
export function describeChangePath(path: string): string {
  if (path.startsWith('parameters.')) return `Paramètre ${path.slice('parameters.'.length)}`;
  if (path.startsWith('fees.')) return `Frais ${path.slice('fees.'.length)}`;
  return CHANGE_LABELS[path] ?? path;
}

/** Valeur d'un changement sous forme de texte court (null → « — »). */
export function formatChangeValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every(v => typeof v === 'string')) return value.join(', ');
  return JSON.stringify(value);
}
