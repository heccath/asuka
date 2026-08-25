// Controller épargne (P3 — plan point-systeme-complet.md) : comptes, journal et
// retrait (complément du dépôt/transfert existants dans repayments). Gates :
// epargne.lire (lecture) / epargne.executer (retrait).
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getPrisma, getTenantId } from '../db/context.js';
import { HttpError } from '../http-errors.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'epargne', action);
  return req.auth.sub;
}

@Controller('api/v1/savings')
export class SavingsController {
  // Comptes d'épargne (RLS tenant) avec le nom du client.
  @Get('accounts')
  async accounts(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const tenantId = await getTenantId();
    const rows = await prisma.savingsAccount.findMany({
      where: { tenantId, status: 'actif' },
      select: {
        id: true,
        accountNo: true,
        balance: true,
        blockedAmount: true,
        status: true,
        clientId: true,
        client: { select: { lastName: true } },
      },
      orderBy: { accountNo: 'asc' },
    });
    return {
      accounts: rows.map(r => ({
        id: r.id,
        accountNo: r.accountNo,
        balance: r.balance,
        blockedAmount: r.blockedAmount,
        status: r.status,
        clientId: r.clientId,
        clientName: r.client?.lastName ?? null,
      })),
    };
  }

  // Journal d'un compte (dernières opérations d'abord).
  @Get('accounts/:id/transactions')
  async transactions(
    @Req() req: Request,
    @Param('id') accountId: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const prisma = getPrisma();
    const rows = await prisma.savingsTransaction.findMany({
      where: { accountId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { transactions: rows };
  }

  // Retrait d'épargne : solde disponible = balance − bloqué, montant > 0,
  // opération tracée (audit + transaction).
  @Post('accounts/:id/withdraw')
  async withdraw(
    @Req() req: Request,
    @Param('id') accountId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new HttpError('amount doit être un montant positif.', 400, 'bad_request');
    }
    const prisma = getPrisma();
    const account = await prisma.savingsAccount.findUnique({
      where: { id: accountId },
    });
    if (!account) throw new HttpError('Compte introuvable.', 404, 'not_found');

    const available = Number(account.balance) - Number(account.blockedAmount);
    if (amount > available) {
      throw new HttpError('Solde disponible insuffisant pour ce retrait.', 400, 'bad_request');
    }

    await prisma.savingsAccount.update({
      where: { id: accountId },
      data: {
        balance: { decrement: amount },
      },
    });
    const txn = await prisma.savingsTransaction.create({
      data: {
        accountId,
        type: 'retrait',
        amount: String(amount),
        channel: typeof body.channel === 'string' ? (body.channel as never) : 'guichet',
        receiptRef: typeof body.receiptRef === 'string' ? body.receiptRef : undefined,
        createdBy: actor,
      },
      select: { id: true },
    });

    await auditWrite({
      action: 'savings.withdraw',
      entityType: 'savings_accounts',
      entityId: accountId,
      before: { balance: account.balance },
      after: { balance: Number(account.balance) - amount, amount },
    });

    return { transaction: { id: txn.id, type: 'retrait', amount } };
  }
}
