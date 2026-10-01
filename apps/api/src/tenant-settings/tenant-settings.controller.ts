// Paramètres de l'OPÉRATEUR (migration 0052, ADR-007) — identité, devise,
// branding et configuration JSONB. Le contrôleur est accessible au rôle
// `super_admin` de l'opérateur (il n'y a plus de console plateforme).
//
// Le contrat HTTP est inchangé (`/api/v1/tenant`) : le front et l'e2e
// l'interrogent déjà sous ce préfixe, le renommer ferait casser 20 fichiers
// et l'e2e pour un gain cosmétique.
import { Body, Controller, Get, Patch, Put, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getDb, getTenantId } from '../db/context.js';
import { operator } from '../db/schema.js';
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
    const db = getDb();
    const rows = await db
      .select()
      .from(operator)
      .where(eq(operator.id, await getTenantId()))
      .limit(1);
    if (!rows[0]) throw new HttpError('Opérateur absent.', 400, 'bad_request');
    return { tenant: rows[0] };
  }

  @Get('settings')
  async get(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const rows = await db
      .select({ config: operator.config })
      .from(operator)
      .where(eq(operator.id, await getTenantId()))
      .limit(1);
    if (!rows[0]) throw new HttpError('Opérateur absent.', 400, 'bad_request');
    return { settings: rows[0].config ?? {} };
  }

  @Patch('settings')
  async patch(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const db = getDb();
    const tenantId = await getTenantId();
    const input = typeof body.settings === 'object' && body.settings !== null ? body.settings : {};
    const current = await db
      .select({ config: operator.config })
      .from(operator)
      .where(eq(operator.id, tenantId))
      .limit(1);
    if (!current[0]) throw new HttpError('Opérateur absent.', 400, 'bad_request');
    const merged = {
      ...(typeof current[0].config === 'object' && current[0].config !== null
        ? (current[0].config as Record<string, unknown>)
        : {}),
      ...(input as Record<string, unknown>),
    };
    await db.update(operator).set({ config: merged }).where(eq(operator.id, tenantId));
    return { settings: merged };
  }

  @Put()
  async updateTenant(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const db = getDb();
    const tenantId = await getTenantId();
    const current = await db.select().from(operator).where(eq(operator.id, tenantId)).limit(1);
    if (!current[0]) throw new HttpError('Opérateur absent.', 400, 'bad_request');

    const str = (v: unknown): string | null => (typeof v === 'string' ? v.trim() || null : null);
    const data: Record<string, unknown> = {};
    const fields = [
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
    ];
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

    const updated = await db
      .update(operator)
      .set(data)
      .where(eq(operator.id, tenantId))
      .returning();
    await auditWrite({
      action: 'operator.updated',
      entityType: 'operator',
      entityId: tenantId,
      before: current[0],
      after: updated[0],
    });
    return { tenant: updated[0] };
  }
}
