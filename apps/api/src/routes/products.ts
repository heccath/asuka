// Routes Produits du portail (SP18-T2 — US-P-15, 18) :
//  - GET  /api/v1/products        : catalogue complet (paramètres + frais) ;
//  - POST /api/v1/products        : création (version 1) ;
//  - PATCH /api/v1/products/:id   : modification (incrémente la version) ;
//  - PATCH /api/v1/products/:id/status : activer / suspendre / archiver.
// Gates : lecture → parametrage.lire ; écriture → parametrage.configurer.
import { Router, type Request, type Response } from 'express';

import { AuthError } from '../auth/errors.js';
import { HttpError } from '../http-errors.js';
import {
  createProduct,
  getProduct,
  listProducts,
  setProductStatus,
  updateProduct,
  type ProductInput,
} from '../products/service.js';

import { requirePermission } from './me.js';

export const productsRouter = Router();

async function gate(req: Request, res: Response, action: string): Promise<string | null> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  if (!(await requirePermission(req.auth.sub, 'parametrage', action))) {
    res.status(403).json({ error: 'forbidden', message: `Permission parametrage.${action} requise.` });
    return null;
  }
  return req.auth.sub;
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : undefined;
}

function parseInput(body: Record<string, unknown>): ProductInput {
  const fees = Array.isArray(body.fees)
    ? (body.fees as { feeType: string; mode?: string; value: number; imputation?: string }[])
    : undefined;
  return {
    code: typeof body.code === 'string' ? body.code : '',
    name: typeof body.name === 'string' ? body.name : '',
    type: typeof body.type === 'string' ? body.type : '',
    currencies: Array.isArray(body.currencies) ? (body.currencies as string[]) : undefined,
    parameters: obj(body.parameters),
    fees,
  };
}

productsRouter.get('/api/v1/products', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'lire');
    if (!sub) return;
    res.json({ products: await listProducts() });
  } catch (err) {
    next(err);
  }
});

productsRouter.get('/api/v1/products/:id', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'lire');
    if (!sub) return;
    res.json({ product: await getProduct(req.params.id) });
  } catch (err) {
    next(err);
  }
});

productsRouter.post('/api/v1/products', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'configurer');
    if (!sub) return;
    const product = await createProduct(sub, parseInput((req.body ?? {}) as Record<string, unknown>));
    res.status(201).json({ product });
  } catch (err) {
    next(err);
  }
});

productsRouter.patch('/api/v1/products/:id', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input: Partial<ProductInput> = {
      name: typeof body.name === 'string' ? body.name : undefined,
      currencies: Array.isArray(body.currencies) ? (body.currencies as string[]) : undefined,
      parameters: obj(body.parameters),
      fees: Array.isArray(body.fees)
        ? (body.fees as { feeType: string; mode?: string; value: number; imputation?: string }[])
        : undefined,
    };
    res.json({ product: await updateProduct(sub, req.params.id, input) });
  } catch (err) {
    next(err);
  }
});

productsRouter.patch('/api/v1/products/:id/status', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = body.status;
    if (status !== 'actif' && status !== 'suspendu' && status !== 'archive') {
      throw new HttpError('status : actif | suspendu | archive.', 400, 'bad_request');
    }
    res.json({ product: await setProductStatus(sub, req.params.id, status) });
  } catch (err) {
    next(err);
  }
});
