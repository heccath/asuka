// Controller épargne (P3 — plan point-systeme-complet.md) : comptes, journal et
// retrait (complément du dépôt/transfert existants dans repayments). Gates :
// epargne.lire (lecture) / epargne.executer (retrait).
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { desc, eq, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { clients, savingsAccounts, savingsTransactions } from '../db/schema.js';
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
    const db = getDb();
    const rows = await db
      .select({
        id: savingsAccounts.id,
        accountNo: savingsAccounts.accountNo,
        balance: savingsAccounts.balance,
        blockedAmount: savingsAccounts.blockedAmount,
        status: savingsAccounts.status,
        clientId: clients.id,
        clientName: clients.lastName,
      })
      .from(savingsAccounts)
      .innerJoin(clients, eq(clients.id, savingsAccounts.clientId))
      .where(eq(savingsAccounts.status, 'actif'))
      .orderBy(savingsAccounts.accountNo);
    return { accounts: rows };
  }

  // Journal d'un compte (dernières opérations d'abord).
  @Get('accounts/:id/transactions')
  async transactions(
    @Req() req: Request,
    @Param('id') accountId: string
  ): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const rows = await db
      .select()
      .from(savingsTransactions)
      .where(eq(savingsTransactions.accountId, accountId))
      .orderBy(desc(savingsTransactions.createdAt))
      .limit(50);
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
    const db = getDb();
    const [account] = await db
      .select()
      .from(savingsAccounts)
      .where(eq(savingsAccounts.id, accountId))
      .limit(1);
    if (!account) throw new HttpError('Compte introuvable.', 404, 'not_found');

    const available = Number(account.balance) - Number(account.blockedAmount);
    if (amount > available) {
      throw new HttpError('Solde disponible insuffisant pour ce retrait.', 400, 'bad_request');
    }

    await db
      .update(savingsAccounts)
      .set({ balance: sql`${savingsAccounts.balance} - ${amount}`, updatedAt: sql`now()` })
      .where(eq(savingsAccounts.id, accountId));
    const [txn] = await db
      .insert(savingsTransactions)
      .values({
        accountId,
        type: 'retrait',
        amount: String(amount),
        channel: typeof body.channel === 'string' ? (body.channel as never) : 'guichet',
        receiptRef: typeof body.receiptRef === 'string' ? body.receiptRef : undefined,
        createdBy: actor,
      })
      .returning({ id: savingsTransactions.id });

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
