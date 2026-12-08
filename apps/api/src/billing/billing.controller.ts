// Controller Facturation (D10d). Lecture : facturation.lire. Génération de
// facture et enregistrement de règlement (phase 10) : facturation.creer.
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import {
  generateMonthlyInvoice,
  getConsumption,
  getInvoiceDetail,
  listInvoices,
  parsePeriod,
  recordInvoicePayment,
} from './service.js';

@Controller('api/v1/billing')
export class BillingController {
  @Get('invoices')
  async invoices(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'facturation', 'lire');
    return { invoices: await listInvoices() };
  }

  @Get('invoices/:id')
  async invoice(@Req() req: Request, @Param('id') id: string): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'facturation', 'lire');
    return getInvoiceDetail(id);
  }

  @Get('consumption')
  async consumption(@Req() req: Request): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'facturation', 'lire');
    return getConsumption();
  }

  @Post('invoices/generate')
  async generate(@Req() req: Request, @Body() body: { period?: string }): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'facturation', 'creer');
    const period = body?.period ? parsePeriod(body.period) : undefined;
    return generateMonthlyInvoice(period);
  }

  @Post('invoices/:id/payments')
  async pay(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: { amount?: number; method?: string; reference?: string | null }
  ): Promise<unknown> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'facturation', 'creer');
    if (typeof body?.amount !== 'number' || typeof body?.method !== 'string') {
      throw new HttpError('Montant et mode de règlement requis.', 400, 'bad_request');
    }
    return recordInvoicePayment(id, {
      amount: body.amount,
      method: body.method,
      reference: body.reference ?? null,
      receivedBy: req.auth.sub,
    });
  }
}
