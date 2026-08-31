// Paramètres du tenant (Phase E2) — configuration accessible au DG (son
// tenant) ET au super admin (via la console). Lecture/écriture du JSONB
// tenants.config (devise, fuseau, plafonds, seuils) — requêtes scopées RLS,
// gates parametrage.lire / parametrage.configurer.
import { Body, Controller, Get, Patch, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getPrisma, getTenantId } from '../db/context.js';
import { HttpError } from '../http-errors.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'parametrage', action);
  return req.auth.sub;
}

@Controller('api/v1/tenant')
export class TenantSettingsController {
  @Get()
  async getTenant(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const row = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        code: true,
        name: true,
        legalName: true,
        sigle: true,
        registrationNumber: true,
        taxId: true,
        licenseNumber: true,
        licenseDate: true,
        incorporationDate: true,
        country: true,
        baseCurrency: true,
        status: true,
        headquartersAddress: true,
        city: true,
        region: true,
        postalCode: true,
        contactPhone: true,
        contactEmail: true,
        website: true,
        directorName: true,
        directorEmail: true,
        displayName: true,
        logoUrl: true,
        logoDarkUrl: true,
        faviconUrl: true,
        primaryColor: true,
        secondaryColor: true,
        config: true,
      },
    });
    if (!row) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
    return { tenant: row };
  }

  @Get('settings')
  async get(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const row = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { config: true },
    });
    if (!row) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
    return { settings: row.config ?? {} };
  }

  @Patch('settings')
  async patch(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const input = typeof body.settings === 'object' && body.settings !== null ? body.settings : {};
    const current = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { config: true },
    });
    if (!current) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
    const merged = {
      ...(typeof current.config === 'object' && current.config !== null
        ? (current.config as Record<string, unknown>)
        : {}),
      ...(input as Record<string, unknown>),
    };
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { config: merged as never },
    });
    return { settings: merged };
  }

  @Put()
  async updateTenant(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const current = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!current) throw new HttpError('Tenant non résolu.', 400, 'bad_request');

    const str = (v: unknown): string | null => (typeof v === 'string' ? v.trim() || null : null);
    const data: Record<string, unknown> = {};
    const fields: (keyof typeof current)[] = [
      'name',
      'legalName',
      'sigle',
      'registrationNumber',
      'taxId',
      'licenseNumber',
      'contactPhone',
      'contactEmail',
      'website',
      'city',
      'region',
      'postalCode',
      'headquartersAddress',
      'directorName',
      'directorEmail',
      'displayName',
      'logoUrl',
      'logoDarkUrl',
      'faviconUrl',
      'primaryColor',
      'secondaryColor',
    ] as never[];
    for (const f of fields) {
      if (f in body) data[f] = str(body[f]);
    }
    if (
      'country' in body &&
      typeof body.country === 'string' &&
      /^[A-Za-z]{2}$/.test(body.country.trim())
    )
      data.country = body.country.trim().toUpperCase();
    if (
      'baseCurrency' in body &&
      typeof body.baseCurrency === 'string' &&
      /^[A-Za-z]{3}$/.test(body.baseCurrency.trim())
    )
      data.baseCurrency = body.baseCurrency.trim().toUpperCase();
    if ('licenseDate' in body)
      data.licenseDate = body.licenseDate ? new Date(String(body.licenseDate)) : null;
    if ('incorporationDate' in body)
      data.incorporationDate = body.incorporationDate
        ? new Date(String(body.incorporationDate))
        : null;

    if (Object.keys(data).length === 0)
      throw new HttpError('Aucun champ à mettre à jour.', 400, 'bad_request');

    const updated = await prisma.tenant.update({ where: { id: tenantId }, data: data as never });
    await auditWrite({
      action: 'tenant.updated',
      entityType: 'tenants',
      entityId: tenantId,
      before: current,
      after: updated,
    });
    return { tenant: updated };
  }
}
