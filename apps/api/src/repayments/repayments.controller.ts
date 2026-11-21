// Controller Remboursements (SP21, ADR-006) — reproduit routes/repayments.ts
// (US-C-29 → 36, US-C-39).
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { assertUuid } from '../credits/applications.js';
import { HttpError } from '../http-errors.js';
import { depositToAccount, parseChannel } from '../savings/service.js';

import {
  internalTransfer,
  listRepayments,
  partialEarlyRepayment,
  quoteEarlyRepayment,
  recordRepayment,
  requestMoratorium,
  requestRescheduling,
} from './service.js';

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

@Controller('api/v1')
export class RepaymentsController {
  // Liste des remboursements (back-office) — remboursements.lire.
  @Get('repayments')
  async list(@Req() req: Request): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'remboursements', 'lire');
    return { repayments: await listRepayments() };
  }

  // Encaissement d'un paiement (US-C-32) — caisse.encaisser.
  @Post('repayments')
  async repay(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'caisse', 'encaisser');
    if (!str(body.contractId) || num(body.amount) === undefined || !str(body.channel)) {
      throw new HttpError('contractId, amount et channel sont requis.', 400, 'bad_request');
    }
    assertUuid(body.contractId as string, 'Contrat');
    const result = await recordRepayment({
      contractId: body.contractId as string,
      amount: num(body.amount) ?? 0,
      channel: body.channel as 'guichet' | 'mobile_money' | 'carte' | 'virement' | 'hors_ligne',
      registerId: str(body.registerId),
      excessAllocation:
        body.excessAllocation === 'compte_attente' ? 'compte_attente' : 'echeances_suivantes',
      clientUuid: str(body.clientUuid),
      requestedBy: req.auth.sub,
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
    });
    return { repayment: result };
  }

  // Solde d'anticipation (US-C-33) — credits.lire.
  @Get('repayments/:id/quote-early')
  async quoteEarly(
    @Req() req: Request,
    @Param('id') contractId: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'lire');
    assertUuid(contractId, 'Contrat');
    return { quote: await quoteEarlyRepayment(contractId) };
  }

  // Anticipation partielle (US-C-33) — credits.octroyer.
  @Post('repayments/:id/early')
  async early(
    @Req() req: Request,
    @Param('id') contractId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'octroyer');
    if (num(body.amount) === undefined) {
      throw new HttpError('amount est requis.', 400, 'bad_request');
    }
    assertUuid(contractId, 'Contrat');
    const channel =
      body.channel === 'mobile_money' || body.channel === 'carte' || body.channel === 'virement'
        ? body.channel
        : 'guichet';
    const result = await partialEarlyRepayment(contractId, num(body.amount) ?? 0, req.auth.sub, {
      channel,
      registerId: str(body.registerId),
    });
    return { repayment: result };
  }

  // Moratoire (US-C-34) — credits.octroyer.
  @Post('repayments/:id/moratorium')
  async moratorium(
    @Req() req: Request,
    @Param('id') contractId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'octroyer');
    assertUuid(contractId, 'Contrat');
    const months = num(body.months) ?? 1;
    const result = await requestMoratorium({
      contractId,
      requestedBy: req.auth.sub,
      months,
      reason: str(body.reason) ?? '',
    });
    return { moratorium: result };
  }

  // Dépôt d'épargne (US-C-35) — epargne.creer.
  @Post('savings/deposit')
  async deposit(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'epargne', 'creer');
    if (!str(body.accountId) || num(body.amount) === undefined) {
      throw new HttpError('accountId et amount sont requis.', 400, 'bad_request');
    }
    const result = await depositToAccount({
      accountId: body.accountId as string,
      amount: num(body.amount) ?? 0,
      channel: parseChannel(body.channel),
      requestedBy: req.auth.sub,
      registerId: str(body.registerId),
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
    });
    return { deposit: result };
  }

  // Transfert interne (US-C-36) — epargne.executer.
  @Post('savings/transfer')
  async transfer(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'epargne', 'executer');
    if (
      !str(body.fromAccountId) ||
      !str(body.toAccountId) ||
      num(body.amount) === undefined ||
      num(body.fee) === undefined
    ) {
      throw new HttpError(
        'fromAccountId, toAccountId, amount et fee sont requis.',
        400,
        'bad_request'
      );
    }
    const result = await internalTransfer({
      fromAccountId: body.fromAccountId as string,
      toAccountId: body.toAccountId as string,
      amount: num(body.amount) ?? 0,
      fee: num(body.fee) ?? 0,
      requestedBy: req.auth.sub,
    });
    return { transfer: result };
  }

  // Rééchelonnement (US-C-39) — credits.decider.
  @Post('repayments/:id/rescheduling')
  async rescheduling(
    @Req() req: Request,
    @Param('id') contractId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'credits', 'decider');
    assertUuid(contractId, 'Contrat');
    const result = await requestRescheduling({
      contractId,
      requestedBy: req.auth.sub,
      downPayment: num(body.downPayment) ?? 0,
      months: num(body.months) ?? 1,
    });
    return { rescheduling: result };
  }
}
