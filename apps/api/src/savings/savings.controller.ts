// Controller épargne (P3 — plan point-systeme-complet.md) : comptes, journal et
// retrait. Drizzle via getDb() pour toutes les opérations.
import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { savingsAccounts, savingsTransactions } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

async function gate(req: Request, action: string): Promise<string> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  await gatePermission(req.auth.sub, 'epargne', action);
  return req.auth.sub;
}

@Controller('api/v1/savings')
export class SavingsController {
  @Get('accounts')
  async accounts(@Req() req: Request): Promise<Record<string, unknown>> {
    await gate(req, 'lire');
    const db = getDb();
    const rows = await db.select().from(savingsAccounts).where(eq(savingsAccounts.status, 'actif'));
    return { accounts: rows };
  }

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
      .where(eq(savingsTransactions.accountId, accountId));
    return { transactions: rows };
  }

  @Post('accounts/:id/withdraw')
  async withdraw(
    @Req() req: Request,
    @Param('id') accountId: string,
    @Body() body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const actor = await gate(req, 'executer');
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0)
      throw new HttpError('amount doit être un montant positif.', 400, 'bad_request');
    const db = getDb();
    const account = await db
      .select()
      .from(savingsAccounts)
      .where(eq(savingsAccounts.id, accountId))
      .limit(1);
    if (!account[0]) throw new HttpError('Compte introuvable.', 404, 'not_found');
    const available = Number(account[0].balance) - Number(account[0].blockedAmount);
    if (amount > available)
      throw new HttpError('Solde disponible insuffisant pour ce retrait.', 400, 'bad_request');
    await db
      .update(savingsAccounts)
      .set({ balance: sql`${savingsAccounts.balance} - ${amount}` })
      .where(eq(savingsAccounts.id, accountId));
    const txn = await db
      .insert(savingsTransactions)
      .values({
        accountId,
        type: 'retrait',
        amount: String(amount),
        channel: typeof body.channel === 'string' ? (body.channel as never) : 'guichet',
        createdBy: actor,
      })
      .returning({ id: savingsTransactions.id });
    await auditWrite({
      action: 'savings.withdraw',
      entityType: 'savings_accounts',
      entityId: accountId,
      after: { balance: Number(account[0].balance) - amount, amount },
    });
    return { transaction: { id: txn[0].id, type: 'retrait', amount } };
  }
}
