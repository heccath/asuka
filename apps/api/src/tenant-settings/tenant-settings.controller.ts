// Paramètres du tenant (Phase E2) — configuration accessible au DG (son
// tenant) ET au super admin (via la console). Lecture/écriture du JSONB
// tenants.config (devise, fuseau, plafonds, seuils) — requêtes scopées RLS,
// gates parametrage.lire / parametrage.configurer.
import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getPrisma, getTenantId } from '../db/context.js';
import { HttpError } from '../http-errors.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'parametrage', action);
  return req.auth.sub;
}

@Controller('api/v1/tenant')
export class TenantSettingsController {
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
}
