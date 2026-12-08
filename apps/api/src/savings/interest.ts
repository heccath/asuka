// Intérêts d'épargne (plan-finalisation D2) : calcul mensuel, idempotent par
// compte et par mois. Écriture : D 661000 (intérêts versés) / C 416000.
//
// Formule : intérêt = solde × taux annuel / 100 × jours / 365, où `jours` est le
// nombre de jours du mois (prorata depuis l'ouverture pour un compte ouvert en
// cours de mois). Le solde pris est le solde disponible à l'exécution
// (l'application ne conserve pas de solde quotidien). Montants arrondis au
// franc.
//
// La fonction n'est PAS planifiée ici : un planificateur l'appelle, ou la route
// POST /api/v1/savings/interest/run.
import { and, eq, gt, sql } from 'drizzle-orm';
import type { PoolClient } from 'pg';

import { postSavingsInterestEntry } from '../accounting/postings-savings.js';
import { auditWrite } from '../db/audit.js';
import { getDb, requestContext } from '../db/context.js';
import { getRequestPool } from '../db/establishment-context.js';
import { savingsAccounts, savingsInterestAccruals, savingsTransactions } from '../db/schema.js';

import { clientStructure, productParam, roundMoney } from './service.js';

const MS_DAY = 86_400_000;

/** Exécute `fn` dans le contexte de requête courant, sinon dans une transaction dédiée. */
async function inUnit<T>(fn: () => Promise<T>): Promise<T> {
  if (requestContext.getStore()) return fn();
  const client: PoolClient = await getRequestPool().connect();
  try {
    await client.query('BEGIN');
    const res = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return res;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export function monthPeriod(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function accrueMonthlyInterest(
  asOf: Date = new Date()
): Promise<{ accounts: number; total: number }> {
  const period = monthPeriod(asOf);
  const monthStart = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), 1));
  const nextMonth = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 1));
  const daysInMonth = Math.round((nextMonth.getTime() - monthStart.getTime()) / MS_DAY);

  const candidates = await inUnit(() =>
    getDb()
      .select({ id: savingsAccounts.id })
      .from(savingsAccounts)
      .where(and(eq(savingsAccounts.status, 'actif'), gt(savingsAccounts.balance, '0')))
  );

  let accounts = 0;
  let total = 0;
  for (const c of candidates) {
    const done = await inUnit(async () => {
      const db = getDb();
      const rows = await db
        .select()
        .from(savingsAccounts)
        .where(eq(savingsAccounts.id, c.id))
        .limit(1);
      const acc = rows[0];
      if (!acc || acc.status !== 'actif') return 0;
      const rate =
        acc.interestRate !== null
          ? Number(acc.interestRate)
          : ((await productParam(acc.productId, 'taux_annuel')) ?? 0);
      if (!(rate > 0)) return 0;
      const balance = Number(acc.balance);
      if (!(balance > 0) || acc.createdAt >= nextMonth) return 0;
      const from = acc.createdAt > monthStart ? acc.createdAt : monthStart;
      const days = Math.max(
        1,
        Math.min(daysInMonth, Math.ceil((nextMonth.getTime() - from.getTime()) / MS_DAY))
      );
      const amount = Math.round(roundMoney((balance * rate * days) / 100 / 365));
      if (amount <= 0) return 0;

      // Réservation du mois : la contrainte UNIQUE (compte, période) garantit l'idempotence.
      const accrual = await db
        .insert(savingsInterestAccruals)
        .values({ accountId: acc.id, period, amount: String(amount), rate: String(rate) })
        .onConflictDoNothing({
          target: [savingsInterestAccruals.accountId, savingsInterestAccruals.period],
        })
        .returning({ id: savingsInterestAccruals.id });
      if (!accrual[0]) return 0;

      await db
        .update(savingsAccounts)
        .set({ balance: sql`${savingsAccounts.balance} + ${amount}`, updatedAt: new Date() })
        .where(eq(savingsAccounts.id, acc.id));
      const txn = await db
        .insert(savingsTransactions)
        .values({
          accountId: acc.id,
          type: 'interets_crediteurs',
          amount: String(amount),
          channel: 'virement',
          receiptRef: `INT-${period}`,
        })
        .returning({ id: savingsTransactions.id });
      await db
        .update(savingsInterestAccruals)
        .set({ txnId: txn[0].id })
        .where(eq(savingsInterestAccruals.id, accrual[0].id));
      await postSavingsInterestEntry({
        accrualId: accrual[0].id,
        amount,
        structureId: await clientStructure(acc.clientId),
        entryDate: asOf,
      });
      await auditWrite({
        entityType: 'savings_accounts',
        entityId: acc.id,
        action: 'savings.interest',
        after: { period, amount, rate },
      });
      return amount;
    });
    if (done > 0) {
      accounts += 1;
      total += done;
    }
  }
  return { accounts, total };
}
