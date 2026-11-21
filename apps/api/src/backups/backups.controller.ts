// Controller Supervision des sauvegardes / DRP (D10c) — lecture seule.
// Gate : parametrage.lire.
import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';

import { getBackupStatus, listRestoreExercises } from './service.js';

@Controller('api/v1/backups')
export class BackupsController {
  // État des sauvegardes, RPO/RTO observés, alertes.
  @Get('status')
  async status(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'lire');
    return { status: await getBackupStatus() };
  }

  // Historique des exercices de restauration.
  @Get('restores')
  async restores(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'lire');
    return { restores: await listRestoreExercises() };
  }
}
