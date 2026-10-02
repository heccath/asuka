// Délégations par montant (P5 — point-systeme-complet.md) : plafonds de
// validation par rôle et par action.
//
// Gates (module `roles`, voir CH-1) :
//   GET /delegations        → roles.lire
//   PUT /delegations        → roles.configurer
//
// Une délégation EST une configuration du RBAC (un plafond de validation
// attaché à un rôle) : elle relevait donc de `roles.modifier`, c'est-à-dire
// du simple droit de renommer un rôle. CH-1 la rattache à `roles.configurer`,
// la permission qui gouverne l'éditeur de matrice — cohérent avec
// `/api/v1/roles/:id/permissions`.
//
// ⚠️ Le module `delegations` n'existe pas dans le socle : le changer
// facturerait un 403 à TOUT le monde, y compris au `super_admin`, et
// casserait les panneaux « Délégations » de /bo/roles et /bo/profils
// (apps/web/src/lib/delegations.ts, appelée par les deux pages). La création
// du module relève de la décision de matrice de CH-2, pas de CH-1.
import { Body, Controller, Get, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getPrisma } from '../db/context.js';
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
  // Délégations du tenant.
  @Get()
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const rows = await prisma.roleDelegation.findMany({
      where: {},
      select: { id: true, roleId: true, action: true, maxAmount: true },
    });
    return { delegations: rows };
  }

  // Enregistre une délégation (upsert) ou la retire (maxAmount = null).
  @Put()
  async upsert(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'configurer');
    const prisma = getPrisma();
    const roleId = typeof body.roleId === 'string' ? body.roleId : '';
    const action = typeof body.action === 'string' ? body.action : '';
    const maxAmount =
      body.maxAmount === null || body.maxAmount === undefined ? null : Number(body.maxAmount);
    if (!roleId || !action)
      throw new HttpError('roleId et action sont requis.', 400, 'bad_request');
    if (maxAmount !== null && (!Number.isFinite(maxAmount) || maxAmount <= 0)) {
      throw new HttpError('maxAmount doit être un montant positif.', 400, 'bad_request');
    }

    if (maxAmount === null) {
      await prisma.roleDelegation.deleteMany({
        where: { roleId, action },
      });
      await auditWrite({
        action: 'delegations.removed',
        entityType: 'role_delegations',
        after: { roleId, action },
      });
      return { removed: true };
    }

    await prisma.roleDelegation.upsert({
      where: { roleId_action: { roleId, action } },
      create: { roleId, action, maxAmount: String(maxAmount) },
      update: { maxAmount: String(maxAmount) },
    });
    await auditWrite({
      action: 'delegations.upserted',
      entityType: 'role_delegations',
      after: { roleId, action, maxAmount },
    });
    return { delegation: { roleId, action, maxAmount } };
  }
}
