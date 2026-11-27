// Controller épargne (plan-finalisation D2) : comptes, ouverture, retrait,
// blocage, clôture, relevé, intérêts. Le dépôt et le transfert sont exposés
// par RepaymentsController (savings/deposit, savings/transfer).
import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { parseCalendarRange } from '../common/date-range.js';
import { HttpError } from '../http-errors.js';

import { accrueMonthlyInterest } from './interest.js';
import {
  blockAmount,
  closeAccount,
  completePendingOperation,
  getAccount,
  listAccounts,
  listEvents,
  listSavingsCalendar,
  listSavingsProducts,
  listTransactions,
  openAccount,
  parseChannel,
  unblockAmount,
  withdrawFromAccount,
} from './service.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'epargne', action);
  return req.auth.sub;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function requireStr(v: unknown, field: string): string {
  const s = str(v);
  if (!s) throw new HttpError(`${field} est requis.`, 400, 'bad_request');
  return s;
}

@Controller('api/v1/savings')
export class SavingsController {
  @Get('accounts')
  async accounts(
    @Req() req: Request,
    @Query('status') status?: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { accounts: await listAccounts(status === 'tous') };
  }

  @Get('products')
  async savingsProducts(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { products: await listSavingsProducts() };
  }

  @Get('accounts/:id')
  async account(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { account: await getAccount(id) };
  }

  // Calendrier des mouvements d'épargne sur une période — lire (même gate que les comptes).
  @Get('calendar')
  async calendar(
    @Req() req: Request,
    @Query('from') from?: string,
    @Query('to') to?: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const range = parseCalendarRange(from, to);
    return { range, movements: await listSavingsCalendar(range) };
  }

  @Get('accounts/:id/transactions')
  async transactions(
    @Req() req: Request,
    @Param('id') accountId: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { transactions: await listTransactions(accountId) };
  }

  @Get('accounts/:id/events')
  async events(@Req() req: Request, @Param('id') id: string): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    return { events: await listEvents(id) };
  }

  // Ouverture d'un compte — epargne.creer.
  @Post('accounts')
  async open(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'creer');
    const result = await openAccount({
      clientId: requireStr(body.clientId, 'clientId'),
      productId: requireStr(body.productId, 'productId'),
      initialDeposit:
        body.initialDeposit === undefined ? undefined : (body.initialDeposit as number),
      channel: parseChannel(body.channel),
      registerId: str(body.registerId),
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
      requestedBy: actor,
    });
    return { account: result };
  }

  @Post('accounts/:id/withdraw')
  async withdraw(
    @Req() req: Request,
    @Param('id') accountId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    const result = await withdrawFromAccount({
      accountId,
      amount: body.amount as number,
      channel: parseChannel(body.channel),
      registerId: str(body.registerId),
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
      requestedBy: actor,
    });
    return {
      transaction: {
        id: result.id,
        type: 'retrait',
        amount: Number(body.amount),
        status: result.status,
        operationId: result.operationId,
        receiptNo: result.receiptNo,
      },
    };
  }

  // Validation (2ᵉ personne + OTP) d'une opération de guichet au-delà du plafond.
  @Post('operations/:operationId/validate')
  async validate(
    @Req() req: Request,
    @Param('operationId') operationId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    const result = await completePendingOperation({
      operationId,
      counterpartUser: str(body.counterpartUser) ?? actor,
      otpCode: requireStr(body.otpCode, 'otpCode'),
    });
    return { operation: result };
  }

  @Post('accounts/:id/block')
  async block(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    return {
      account: await blockAmount({
        accountId: id,
        amount: body.amount as number,
        reason: body.reason,
        actor,
      }),
    };
  }

  @Post('accounts/:id/unblock')
  async unblock(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    return {
      account: await unblockAmount({
        accountId: id,
        amount: body.amount as number,
        reason: body.reason,
        actor,
      }),
    };
  }

  @Post('accounts/:id/close')
  async close(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    const payout =
      body.payout && typeof body.payout === 'object'
        ? {
            channel: parseChannel((body.payout as Record<string, unknown>).channel),
            registerId: str((body.payout as Record<string, unknown>).registerId),
          }
        : undefined;
    return { account: await closeAccount({ accountId: id, reason: body.reason, actor, payout }) };
  }

  // Calcul des intérêts du mois (idempotent) — epargne.executer.
  @Post('interest/run')
  async runInterest(
    @Req() req: Request,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    await gate(req, 'executer');
    let asOf: Date | undefined;
    if (body.asOf !== undefined) {
      asOf = new Date(String(body.asOf));
      if (Number.isNaN(asOf.getTime())) {
        throw new HttpError('asOf doit être une date valide (AAAA-MM-JJ).', 400, 'bad_request');
      }
    }
    return { interest: await accrueMonthlyInterest(asOf) };
  }
}
