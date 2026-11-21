// Controller Caisse (SP21, ADR-006) — reproduit routes/cash.ts (US-O-01 → 07).
import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';
import { structureInScope } from '../structures/service.js';

import {
  createRegister,
  getClosure,
  listClosures,
  listOperations,
  listRegisters,
  listTransfers,
  openRegister,
  recordCashOperation,
  transferBetweenRegisters,
  validatePendingOperation,
} from './service.js';

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

const VALID_TYPES = ['encaissement', 'decaissement', 'depot_banque', 'retrait_banque'];
const VALID_CATEGORIES = ['echeance', 'epargne', 'tontine', 'caution', 'frais', 'credit', 'autre'];

@Controller('api/v1/cash')
export class CashController {
  // Liste des caisses — caisse.lire.
  @Get('registers')
  async registers(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'lire');
    return { registers: await listRegisters() };
  }

  // Création d'une caisse rattachée à une agence — caisse.creer (DG).
  @Post('registers')
  async createRegisterHandler(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'creer');
    const name = str(body.name);
    const structureId = str(body.structureId);
    if (!name || !structureId) {
      throw new HttpError('name et structureId sont requis.', 400, 'bad_request');
    }
    if (!(await structureInScope(structureId))) {
      throw new HttpError('Structure hors de votre périmètre de consultation.', 400, 'bad_request');
    }
    const register = await createRegister({
      name,
      structureId,
      type: str(body.type),
      fundFloor: num(body.fundFloor),
      cashCap: num(body.cashCap),
      opCap: num(body.opCap),
    });
    return { register };
  }

  // Ouverture de journée — caisse.ouvrir.
  @HttpCode(200)
  @Post('registers/:id/open')
  async open(
    @Req() req: Request,
    @Param('id') registerId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'ouvrir');
    const fund = num(body.fund) ?? 0;
    return { register: await openRegister(registerId, req.auth.sub, fund) };
  }

  // Opération de caisse (encaissement / décaissement) — caisse.encaisser.
  @Post('operations')
  async operation(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'encaisser');
    if (
      !str(body.registerId) ||
      !VALID_TYPES.includes(String(body.type ?? '')) ||
      !VALID_CATEGORIES.includes(String(body.category ?? '')) ||
      num(body.amount) === undefined
    ) {
      throw new HttpError('registerId, type, category et amount sont requis.', 400, 'bad_request');
    }
    const result = await recordCashOperation({
      registerId: body.registerId as string,
      type: body.type as 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque',
      category: body.category as never,
      amount: body.amount as number,
      clientId: str(body.clientId),
      contractId: str(body.contractId),
      accountId: str(body.accountId),
      requestedBy: req.auth.sub,
      counterpartUser: str(body.counterpartUser),
      otpCode: str(body.otpCode),
    });
    return { operation: result };
  }

  // Transfert entre caisses — caisse.transferer.
  @Post('operations/transfer')
  async transfer(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'transferer');
    if (!str(body.fromRegister) || !str(body.toRegister) || num(body.amount) === undefined) {
      throw new HttpError('fromRegister, toRegister et amount sont requis.', 400, 'bad_request');
    }
    const result = await transferBetweenRegisters({
      fromRegister: body.fromRegister as string,
      toRegister: body.toRegister as string,
      amount: body.amount as number,
      requestedBy: req.auth.sub,
      transportRef: str(body.transportRef),
    });
    return { transfer: result };
  }

  // Validation d'une opération en attente (2ᵉ personne + OTP, US-O-03) — caisse.encaisser.
  @HttpCode(200)
  @Post('operations/:id/validate')
  async validateOperation(
    @Req() req: Request,
    @Param('id') operationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'encaisser');
    // Par défaut, le valideur est l'utilisateur connecté (2ᵉ personne, OTP reçu sur son téléphone).
    const counterpart = str(body.counterpartUser) ?? req.auth.sub;
    if (!str(body.otpCode)) {
      throw new HttpError('otpCode est requis.', 400, 'bad_request');
    }
    const result = await validatePendingOperation({
      operationId,
      counterpartUser: counterpart,
      otpCode: body.otpCode as string,
    });
    return { operation: result };
  }

  // Liste des clôtures (filtrable par caisse et par date) — caisse.lire.
  @Get('closures')
  async closures(
    @Req() req: Request,
    @Query() q: Record<string, string | undefined>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'lire');
    const date = /^d{4}-d{2}-d{2}$/;
    if ((q.from && !date.test(q.from)) || (q.to && !date.test(q.to))) {
      throw new HttpError('from et to doivent être au format AAAA-MM-JJ.', 400, 'bad_request');
    }
    return {
      closures: await listClosures({
        registerId: str(q.registerId),
        from: str(q.from),
        to: str(q.to),
      }),
    };
  }

  // Détail d'une clôture (comptage par coupures + procédure d'écart) — caisse.lire.
  @Get('closures/:id')
  async closureDetail(
    @Req() req: Request,
    @Param('id') closureId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'lire');
    return { closure: await getClosure(closureId) };
  }

  // Transferts entre caisses — caisse.lire.
  @Get('transfers')
  async transfers(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'lire');
    return { transfers: await listTransfers() };
  }

  // Journal de caisse — caisse.lire.
  @Get('registers/:id/ops')
  async operations(
    @Req() req: Request,
    @Param('id') registerId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'lire');
    return { operations: await listOperations(registerId) };
  }
}
