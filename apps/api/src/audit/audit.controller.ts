// Controller audit BO (opérateur) — journal d'audit d'un utilisateur.
// Gate : utilisateurs.lire (module 'utilisateurs', action 'lire').
import { Controller, Get, Param, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import { listUserAudit } from './audit.service.js';

@Controller('api/v1/audit')
export class AuditController {
  @Get('user/:userId')
  async userAudit(
    @Req() req: Request,
    @Param('userId') userId: string,
    @Query() query: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'utilisateurs', 'lire');

    if (!userId || userId.length < 10) {
      throw new HttpError('userId invalide.', 400, 'bad_request');
    }

    const limit = typeof query.limit === 'string' ? Number(query.limit) || 100 : 100;
    const entries = await listUserAudit(userId, Math.min(limit, 500));
    return { entries };
  }
}
