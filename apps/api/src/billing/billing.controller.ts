// Controller Facturation (SP21, ADR-006) — reproduit routes/billing.ts
// (SP19-T1 — US-P-19 → 21).
// Gates : lecture → facturation.lire ; génération/règlement → facturation.executer.
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  generateInvoice,
  getConsumption,
  getInvoice,
  listInvoices,
  payInvoice,
  type PaymentInput,
} from './service.js';

@Controller('api/v1/billing')
export class BillingController {
  @Get('invoices')
  async invoices(@Req() req: Request): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'lire');
    void sub;
    return { invoices: await listInvoices() };
  }

  @Get('invoices/:id')
  async invoice(@Req() req: Request, @Param('id') invoiceId: string): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'lire');
    void sub;
    return { invoice: await getInvoice(invoiceId) };
  }

  // Émettre la facture d'une période (idempotent — 1 facture par tenant × mois).
  @Post('invoices/generate')
  async generate(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'executer');
    const period = typeof body.period === 'string' ? body.period : currentPeriod();
    return { invoice: await generateInvoice(sub, period) };
  }

  // Régler (partiel ou total).
  @HttpCode(200)
  @Post('invoices/:id/pay')
  async pay(
    @Req() req: Request,
    @Param('id') invoiceId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'executer');
    const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
    const method = typeof body.method === 'string' ? body.method : '';
    const reference = typeof body.reference === 'string' ? body.reference : undefined;
    if (!method) throw new HttpError('method est requis.', 400, 'bad_request');
    const input: PaymentInput = { amount, method, reference };
    return { invoice: await payInvoice(sub, invoiceId, input) };
  }

  // Consommation (US-P-20).
  @Get('consumption')
  async consumption(
    @Req() req: Request,
    @Query() query: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    const sub = await gate(req, 'lire');
    void sub;
    const period = typeof query.period === 'string' ? query.period : currentPeriod();
    return { consumption: await getConsumption(period) };
  }
}

/** Gate : renvoie l'id de l'utilisateur (jeton requis + permission facturation). */
async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'facturation', action);
  return req.auth.sub;
}

/** Période courante au format YYYY-MM (UTC). */
function currentPeriod(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}
