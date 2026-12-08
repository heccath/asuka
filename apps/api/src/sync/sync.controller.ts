// Controller Synchronisation hors-ligne — Phase 8 (fin-E2).
// Réservé aux comptes INTERNES (mobile agent, poste opérateur) — jeton
// `req.auth` standard, comme toute route interne. Le portail client a son
// propre jeton (claims cid+jti, client-tokens.ts) et ne passe pas ici — un
// mapping client-portal vers ce protocole générique est documenté comme
// hors périmètre (decisions-phase8.md).
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { HttpError } from '../http-errors.js';

import { acknowledge, catalogDelta, isCatalogType, pull, pushBatch } from './service.js';

@Controller('api/v1/sync')
export class SyncController {
  @Post('push')
  async push(@Req() req: Request, @Body() body: Record<string, unknown>) {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const deviceId = typeof body.device_id === 'string' ? body.device_id : '';
    const operations = Array.isArray(body.operations) ? body.operations : [];
    if (!deviceId) throw new HttpError('device_id est requis.', 400, 'bad_request');
    if (operations.length > 100) {
      throw new HttpError('Lot trop volumineux (100 opérations maximum).', 422, 'bad_request');
    }
    const result = await pushBatch(
      req.auth.sub,
      deviceId,
      operations as {
        client_uuid: string;
        entity_type: string;
        payload: Record<string, unknown>;
        emitted_at?: string;
        parent_entity_uuid?: string;
      }[]
    );
    return result;
  }

  @HttpCode(204)
  @Post('ack')
  async ack(@Req() req: Request, @Body() body: Record<string, unknown>) {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const deviceId = typeof body.device_id === 'string' ? body.device_id : '';
    const acks = Array.isArray(body.acks) ? body.acks : [];
    if (!deviceId) throw new HttpError('device_id est requis.', 400, 'bad_request');
    await acknowledge(deviceId, acks as { client_uuid: string; receipt_no: string }[]);
  }

  @Get('pull')
  async pull(@Req() req: Request, @Query('since') since?: string) {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const deviceId =
      typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'] : 'unknown';
    return pull(req.auth.sub, deviceId, since);
  }

  @Get('catalog/:type')
  async catalog(@Req() req: Request, @Param('type') type: string, @Query('since') since?: string) {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!isCatalogType(type)) {
      throw new HttpError(`Type de référentiel inconnu : ${type}.`, 404, 'not_found');
    }
    const items = await catalogDelta(type, since);
    return { type, since: since ?? '', items };
  }
}
