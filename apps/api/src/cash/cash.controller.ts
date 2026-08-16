// Controller Caisse (SP21, ADR-006) — reproduit routes/cash.ts (US-O-01 → 07).
import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { HttpError } from '../http-errors.js';
import { structureInScope } from '../structures/service.js';

import {
  createRegister,
  listOperations,
  listRegisters,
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
const VALID_CATEGORIES = [
  'echeance',
  'epargne',
  'tontine',
  'caution',
  'frais',
  'credit',
  'autre',
];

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
    if (!str(body.counterpartUser) || !str(body.otpCode)) {
      throw new HttpError('counterpartUser et otpCode sont requis.', 400, 'bad_request');
    }
    const result = await validatePendingOperation({
      operationId,
      counterpartUser: body.counterpartUser as string,
      otpCode: body.otpCode as string,
    });
    return { operation: result };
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
