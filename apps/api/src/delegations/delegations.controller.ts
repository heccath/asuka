// Délégations par montant (P5 — point-systeme-complet.md) : plafonds de
// validation par rôle et par action. Gate : roles.modifier (DG + super admin).
import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { roleDelegations } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

export const DELEGATION_ACTIONS = [
  { value: 'credits.decider', label: 'Décider un crédit' },
  { value: 'credits.approuver', label: 'Approuver une demande' },
  { value: 'caisse.encaisser', label: 'Encaisser en caisse' },
  { value: 'caisse.decaisser', label: 'Décaisser en caisse' },
] as const;

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'roles', action);
  return req.auth.sub;
}

@Controller('api/v1/delegations')
export class DelegationsController {
  // Délégations du tenant, jointes au rôle.
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const rows = await db
      .select({
        id: roleDelegations.id,
        roleId: roleDelegations.roleId,
        action: roleDelegations.action,
        maxAmount: roleDelegations.maxAmount,
      })
      .from(roleDelegations)
      .where(sql`${roleDelegations.tenantId} = app_current_tenant()::uuid`);
    return { delegations: rows };
  }

  // Enregistre une délégation (upsert) ou la retire (maxAmount = null).
  @Put()
  async upsert(@Req() req: Request, @Body() body: Record<string, unknown>): Promise<Record<string, unknown>> {
    await gate(req, 'modifier');
    const db = getDb();
    const roleId = typeof body.roleId === 'string' ? body.roleId : '';
    const action = typeof body.action === 'string' ? body.action : '';
    const maxAmount = body.maxAmount === null || body.maxAmount === undefined ? null : Number(body.maxAmount);
    if (!roleId || !action) throw new HttpError('roleId et action sont requis.', 400, 'bad_request');
    if (maxAmount !== null && (!Number.isFinite(maxAmount) || maxAmount <= 0)) {
      throw new HttpError('maxAmount doit être un montant positif.', 400, 'bad_request');
    }

    if (maxAmount === null) {
      await db.delete(roleDelegations).where(
        sql`${roleDelegations.roleId} = ${roleId}::uuid AND ${roleDelegations.action} = ${action}`
      );
      await auditWrite({
        action: 'delegations.removed',
        entityType: 'role_delegations',
        after: { roleId, action },
      });
      return { removed: true };
    }

    await db
      .insert(roleDelegations)
      .values({ tenantId: sql`app_current_tenant()`, roleId, action, maxAmount: String(maxAmount) })
      .onConflictDoUpdate({
        target: [roleDelegations.roleId, roleDelegations.action],
        set: { maxAmount: String(maxAmount), updatedAt: sql`now()` },
      });
    await auditWrite({
      action: 'delegations.upserted',
      entityType: 'role_delegations',
      after: { roleId, action, maxAmount },
    });
    return { delegation: { roleId, action, maxAmount } };
  }
}
