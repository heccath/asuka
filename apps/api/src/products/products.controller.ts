// Controller Produits (SP21, ADR-006) — reproduit routes/products.ts
// (SP18-T2 — US-P-15, 18). Gates : parametrage.lire / parametrage.configurer.
import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  createProduct,
  getProduct,
  listProducts,
  setProductStatus,
  updateProduct,
  type ProductInput,
} from './service.js';
import { compareProductVersions, getProductSnapshot, listProductVersions } from './versions.js';

function obj(v: unknown): Record<string, unknown> | undefined {
  return typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : undefined;
}

function versionNo(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new HttpError('Numéro de version invalide (entier ≥ 1).', 400, 'bad_request');
  }
  return n;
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
    reason: typeof body.reason === 'string' ? body.reason : undefined,
  };
}

@Controller('api/v1/products')
export class ProductsController {
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { products: await listProducts() };
  }

  @Get(':id')
  async get(@Req() req: Request, @Param('id') productId: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { product: await getProduct(productId) };
  }

  /** Historique des versions (snapshots immuables), de la plus récente à la plus ancienne. */
  @Get(':id/versions')
  async versions(
    @Req() req: Request,
    @Param('id') productId: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { versions: await listProductVersions(productId) };
  }

  /** Comparaison de deux versions : `?from=1&to=3` (déclarée avant `versions/:n`). */
  @Get(':id/versions/compare')
  async compare(
    @Req() req: Request,
    @Param('id') productId: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { comparison: await compareProductVersions(productId, versionNo(from), versionNo(to)) };
  }

  @Get(':id/versions/:n')
  async version(
    @Req() req: Request,
    @Param('id') productId: string,
    @Param('n') n: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { version: await getProductSnapshot(productId, versionNo(n)) };
  }

  @Post()
  async create(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    const product = await createProduct(sub, parseInput(body));
    return { product };
  }

  @Patch(':id')
  async update(
    @Req() req: Request,
    @Param('id') productId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    const input: Partial<ProductInput> = {
      name: typeof body.name === 'string' ? body.name : undefined,
      currencies: Array.isArray(body.currencies) ? (body.currencies as string[]) : undefined,
      parameters: obj(body.parameters),
      fees: Array.isArray(body.fees)
        ? (body.fees as { feeType: string; mode?: string; value: number; imputation?: string }[])
        : undefined,
      reason: typeof body.reason === 'string' ? body.reason : undefined,
    };
    return { product: await updateProduct(sub, productId, input) };
  }

  @Patch(':id/status')
  async setStatus(
    @Req() req: Request,
    @Param('id') productId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'configurer');
    const status = body.status;
    if (status !== 'actif' && status !== 'suspendu' && status !== 'archive') {
      throw new HttpError('status : actif | suspendu | archive.', 400, 'bad_request');
    }
    return { product: await setProductStatus(sub, productId, status) };
  }
}

/** Gate : renvoie l'id de l'utilisateur (jeton requis + permission). */
async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'parametrage', action);
  return req.auth.sub;
}
