// Controller Recouvrement & clôture (SP21, ADR-006) — reproduit
// routes/collections.ts (US-O-08 → 11, US-O-24/25, US-C-37/38).
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { submitClosure, validateClosure } from '../cash/service.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';

import { executeCollectionAction, listArrears, scanArrears } from './service.js';

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

@Controller('api/v1')
export class CollectionsController {
  // Scan des impayés (US-C-37) — recouvrement.executer.
  @HttpCode(200)
  @Post('collections/scan')
  async scan(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    return { arrears: await scanArrears() };
  }

  // File des impayés (US-O-24) — recouvrement.lire.
  @Get('collections/arrears')
  async arrears(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'lire');
    return { arrears: await listArrears() };
  }

  // Exécuter une relance (US-O-25) — recouvrement.executer.
  @Post('collections/actions')
  async action(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!str(body.arrearId) || !str(body.actionType)) {
      throw new HttpError('arrearId et actionType sont requis.', 400, 'bad_request');
    }
    const result = await executeCollectionAction({
      arrearId: body.arrearId as string,
      actionType: body.actionType as never,
      executedBy: req.auth.sub,
      result: str(body.result),
      channelRef: str(body.channelRef),
    });
    return { action: result };
  }

  // Soumettre une clôture (US-O-08/09) — caisse.cloturer.
  @Post('cash/closures')
  async submitClosure(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'cloturer');
    if (!str(body.registerId) || !Array.isArray(body.counts)) {
      throw new HttpError('registerId et counts (coupures) sont requis.', 400, 'bad_request');
    }
    const counts = (body.counts as { denomination?: unknown; quantity?: unknown }[])
      .filter(c => num(c.denomination) !== undefined && num(c.quantity) !== undefined)
      .map(c => ({ denomination: num(c.denomination) ?? 0, quantity: num(c.quantity) ?? 0 }));
    const result = await submitClosure({
      registerId: body.registerId as string,
      counts,
      requestedBy: req.auth.sub,
    });
    return { closure: result };
  }

  // Valider une clôture (superviseur + OTP si écart, US-O-10) — caisse.cloturer.
  @HttpCode(200)
  @Post('cash/closures/:id/validate')
  async validateClosure(
    @Req() req: Request,
    @Param('id') closureId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'cloturer');
    if (!str(body.otpCode)) {
      throw new HttpError('otpCode est requis.', 400, 'bad_request');
    }
    const result = await validateClosure(closureId, req.auth.sub, body.otpCode as string);
    return { closure: result };
  }
}
