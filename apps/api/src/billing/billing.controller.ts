// Controller Facturation (D10d) — lecture seule. Gate : facturation.lire.
import { Controller, Get, Param, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';

import { getConsumption, getInvoiceDetail, listInvoices } from './service.js';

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
}
