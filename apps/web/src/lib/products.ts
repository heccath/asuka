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
}

function parseParameters(
  parameters: Record<string, unknown>
): Record<string, unknown> {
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
    }),
  });
  return { ...res.product, parameters: parseParameters(res.product.parameters) };
}

export async function updateProductApi(
  id: string,
  input: { name?: string; parameters?: Record<string, unknown> }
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
