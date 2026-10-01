// Controller Produits (SP21, ADR-006) — reproduit routes/products.ts
// (SP18-T2 — US-P-15, 18). Gates : parametrage.lire / parametrage.configurer.
import { Body, Controller, Get, Param, Patch, Post, Req } from '@nestjs/common';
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
