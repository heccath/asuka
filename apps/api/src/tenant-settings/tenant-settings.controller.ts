// Paramètres du tenant (Phase E2) — configuration accessible au DG (son
// tenant) ET au super admin (via la console). Lecture/écriture du JSONB
// tenants.config (devise, fuseau, plafonds, seuils) — requêtes scopées RLS
// (getDb), gates parametrage.lire / parametrage.configurer.
import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';
import { tenants } from '../db/schema.js';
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
    const db = getDb();
    const [row] = await db
      .select({ config: tenants.config })
      .from(tenants)
      .where(eq(tenants.id, sql`app_current_tenant()::uuid`))
      .limit(1);
    if (!row) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
    return { settings: row.config ?? {} };
  }

  @Patch('settings')
  async patch(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const db = getDb();
    const input = typeof body.settings === 'object' && body.settings !== null ? body.settings : {};
    const [current] = await db
      .select({ config: tenants.config })
      .from(tenants)
      .where(eq(tenants.id, sql`app_current_tenant()::uuid`))
      .limit(1);
    if (!current) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
    const merged = {
      ...(typeof current.config === 'object' && current.config !== null
        ? (current.config as Record<string, unknown>)
        : {}),
      ...(input as Record<string, unknown>),
    };
    await db
      .update(tenants)
      .set({ config: merged, updatedAt: sql`now()` })
      .where(eq(tenants.id, sql`app_current_tenant()::uuid`));
    return { settings: merged };
  }
}
