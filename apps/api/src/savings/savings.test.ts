// Tests d'intégration Épargne (plan-finalisation D2) : ouverture, dépôt, retrait
// comptabilisé (balance et caisse), solde minimum, transfert, intérêts
// idempotents, blocage, clôture, double validation au-delà du plafond.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requestContext } from '../db/context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
  createUser,
  operatorId,
  resetBusinessData,
} from '../db/operator-fixtures.js';
import { createRule } from '../rules/rules.service.js';

import { accrueMonthlyInterest } from './interest.js';
import { SavingsController } from './savings.controller.js';
import {
  blockAmount,
  closeAccount,
  depositToAccount,
  openAccount,
  transferBetweenAccounts,
  unblockAmount,
  withdrawFromAccount,
} from './service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let agenceId: string;
let userId: string;
let plainId: string;
let productId: string;
let clientId: string;
let clientBId: string;
let gelId: string;
let kycId: string;
let registerId: string;
let lowCapRegisterId: string;

const controller = new SavingsController();

async function asRequest<T>(fn: () => Promise<T>, uid = userId): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [agenceId]);
  await client.query('SELECT app_set_current_user($1)', [uid]);
  try {
    const result = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

function req(uid: string): Request {
  return { auth: { sub: uid } } as unknown as Request;
}

async function dbBalance(accountId: string): Promise<number> {
  const r = await admin.query<{ b: number }>(
    `SELECT balance::float AS b FROM savings_accounts WHERE id = $1`,
    [accountId]
  );
  return r.rows[0].b;
}

/** Somme débits − crédits sur l'ensemble des écritures (doit être nulle). */
async function journalGap(): Promise<{ debit: number; credit: number }> {
  const r = await admin.query<{ d: number; c: number }>(
    `SELECT COALESCE(SUM(debit),0)::float AS d, COALESCE(SUM(credit),0)::float AS c FROM journal_lines`
  );
  return { debit: r.rows[0].d, credit: r.rows[0].c };
}

async function accountNet(code: string): Promise<number> {
  const r = await admin.query<{ n: number }>(
    `SELECT COALESCE(SUM(l.debit - l.credit),0)::float AS n
       FROM journal_lines l JOIN chart_accounts a ON a.id = l.account_id WHERE a.code = $1`,
    [code]
  );
  return r.rows[0].n;
}

async function cashNet(regId: string): Promise<number> {
  const r = await admin.query<{ n: number }>(
    `SELECT COALESCE(SUM(CASE WHEN type='encaissement' THEN amount ELSE -amount END),0)::float AS n
       FROM cash_operations WHERE register_id = $1 AND status = 'validee'`,
    [regId]
  );
  return r.rows[0].n;
}

async function newClient(kyc: string, aml: string, phone: string): Promise<string> {
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, aml_status, status)
     VALUES ($1, 'Test', $2, $2, $3, $4, 'client') RETURNING id`,
    [agenceId, phone, kyc, aml]
  );
  return c.rows[0].id;
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' });
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE code LIKE 'EPT-%')`
  );
  await admin.query(`DELETE FROM products WHERE code LIKE 'EPT-%'`);

  agenceId = await createStructureRow(admin, 'Agence Épargne', 'agence', undefined, 'Dakar');
  userId = await createUser(admin, 'epargne-d2@test.test', 'hash', agenceId);
  plainId = await createUser(admin, 'epargne-d2-plain@test.test', 'hash', agenceId);
  const roleId = await createTestRole(admin, 'epargne_d2', 'Épargne D2', {
    permissions: [
      { module: 'epargne', action: 'lire' },
      { module: 'epargne', action: 'creer' },
      { module: 'epargne', action: 'executer' },
    ],
  });
  await assignRole(admin, userId, roleId);

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('EPT-LIBRE', 'Épargne libre', 'epargne', 'actif') RETURNING id`
  );
  productId = p.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'taux_annuel', '{"v": 3.65}'),
     ($1, 'solde_minimum', '{"v": 5000}'),
     ($1, 'depot_initial_min', '{"v": 10000}')`,
    [productId]
  );
  clientId = await newClient('valide', 'ok', '771110001');
  clientBId = await newClient('valide', 'ok', '771110002');
  gelId = await newClient('valide', 'gel', '771110003');
  kycId = await newClient('a_valider', 'ok', '771110004');

  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap, status)
     VALUES ($1, 'agence', 'Caisse Épargne', 0, 'ouverte') RETURNING id`,
    [agenceId]
  );
  registerId = r.rows[0].id;
  const r2 = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap, status)
     VALUES ($1, 'point_service', 'Caisse plafonnée', 50000, 'ouverte') RETURNING id`,
    [agenceId]
  );
  lowCapRegisterId = r2.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

let accA: string;
let accB: string;

describe('épargne — ouverture', () => {
  it.skipIf(!reachable)('ouvre un compte avec dépôt initial et numéro unique', async () => {
    const res = await asRequest(() =>
      openAccount({
        clientId,
        productId,
        initialDeposit: 100_000,
        channel: 'guichet',
        registerId,
        requestedBy: userId,
      })
    );
    accA = res.id;
    expect(res.accountNo).toMatch(/^EP-\d{8}$/);
    expect(res.deposit?.status).toBe('execute');
    expect(await dbBalance(accA)).toBe(100_000);
    const ev = await admin.query<{ type: string }>(
      `SELECT type FROM savings_account_events WHERE account_id = $1`,
      [accA]
    );
    expect(ev.rows.map(e => e.type)).toEqual(['ouverture']);
    const rate = await admin.query<{ r: number }>(
      `SELECT interest_rate::float AS r FROM savings_accounts WHERE id=$1`,
      [accA]
    );
    expect(rate.rows[0].r).toBe(3.65);
  });

  it.skipIf(!reachable)('ouvre un second compte avec un numéro différent', async () => {
    const res = await asRequest(() =>
      openAccount({
        clientId: clientBId,
        productId,
        initialDeposit: 20_000,
        channel: 'guichet',
        registerId,
        requestedBy: userId,
      })
    );
    accB = res.id;
    const nos = await admin.query(`SELECT DISTINCT account_no FROM savings_accounts`);
    expect(nos.rowCount).toBe(2);
  });

  it.skipIf(!reachable)('refuse un client dont le KYC n’est pas valide', async () => {
    await expect(
      asRequest(() => openAccount({ clientId: kycId, productId, requestedBy: userId }))
    ).rejects.toThrow(/KYC/);
  });

  it.skipIf(!reachable)('refuse un client gelé', async () => {
    await expect(
      asRequest(() => openAccount({ clientId: gelId, productId, requestedBy: userId }))
    ).rejects.toThrow(/gelés/);
  });

  it.skipIf(!reachable)('refuse un dépôt initial sous le minimum du produit', async () => {
    await expect(
      asRequest(() =>
        openAccount({
          clientId,
          productId,
          initialDeposit: 1000,
          channel: 'guichet',
          registerId,
          requestedBy: userId,
        })
      )
    ).rejects.toThrow(/Dépôt initial insuffisant/);
  });

  it.skipIf(!reachable)('exige la permission epargne.creer', async () => {
    await expect(
      asRequest(() => controller.open(req(plainId), { clientId, productId }), plainId)
    ).rejects.toThrow(/Permission epargne.creer requise/);
  });
});

describe('épargne — dépôt et retrait comptabilisés', () => {
  it.skipIf(!reachable)('le retrait équilibre la balance et la caisse', async () => {
    const cashBefore = await cashNet(registerId);
    const cashLedgerBefore = await accountNet('532000');
    const savingsLedgerBefore = await accountNet('416000');
    await asRequest(() =>
      withdrawFromAccount({
        accountId: accA,
        amount: 30_000,
        channel: 'guichet',
        registerId,
        requestedBy: userId,
      })
    );
    expect(await dbBalance(accA)).toBe(70_000);
    expect(await cashNet(registerId)).toBe(cashBefore - 30_000);
    expect(await accountNet('532000')).toBe(cashLedgerBefore - 30_000);
    expect(await accountNet('416000')).toBe(savingsLedgerBefore + 30_000);
    const g = await journalGap();
    expect(g.debit).toBeCloseTo(g.credit, 2);
  });

  it.skipIf(!reachable)('un dépôt laisse la balance équilibrée et la caisse juste', async () => {
    const cashBefore = await cashNet(registerId);
    await asRequest(() =>
      depositToAccount({
        accountId: accA,
        amount: 15_000,
        channel: 'guichet',
        registerId,
        requestedBy: userId,
      })
    );
    expect(await dbBalance(accA)).toBe(85_000);
    expect(await cashNet(registerId)).toBe(cashBefore + 15_000);
    const g = await journalGap();
    expect(g.debit).toBeCloseTo(g.credit, 2);
    // Solde de la caisse (comptable) = encaissements − décaissements du guichet.
    expect(await accountNet('532000')).toBe(await cashNet(registerId));
  });

  it.skipIf(!reachable)('refuse un retrait qui violerait le solde minimum', async () => {
    await expect(
      asRequest(() =>
        withdrawFromAccount({
          accountId: accA,
          amount: 82_000,
          channel: 'guichet',
          registerId,
          requestedBy: userId,
        })
      )
    ).rejects.toThrow(/solde minimum/);
    expect(await dbBalance(accA)).toBe(85_000);
  });

  it.skipIf(!reachable)('refuse un retrait supérieur au disponible', async () => {
    await expect(
      asRequest(() =>
        withdrawFromAccount({
          accountId: accA,
          amount: 500_000,
          channel: 'guichet',
          registerId,
          requestedBy: userId,
        })
      )
    ).rejects.toThrow(/insuffisant/);
  });

  it.skipIf(!reachable)('refuse un retrait au guichet sans caisse', async () => {
    await expect(
      asRequest(() =>
        withdrawFromAccount({
          accountId: accA,
          amount: 1000,
          channel: 'guichet',
          requestedBy: userId,
        })
      )
    ).rejects.toThrow(/caisse/);
  });

  it.skipIf(!reachable)(
    'au-delà du plafond de la caisse : double validation, solde intact',
    async () => {
      const res = await asRequest(() =>
        withdrawFromAccount({
          accountId: accA,
          amount: 60_000,
          channel: 'guichet',
          registerId: lowCapRegisterId,
          requestedBy: userId,
        })
      );
      expect(res.status).toBe('en_attente_double_validation');
      expect(await dbBalance(accA)).toBe(85_000);
    }
  );

  // D7/D2 (phase 5) : `epargne.plafond_retrait` n'était jamais lu — un retrait
  // ne pouvait être plafonné QUE via la caisse (guichet), jamais sur un canal
  // sans guichet (mobile money, virement). Ici : rejet net, solde intact.
  it.skipIf(!reachable)(
    'epargne.plafond_retrait (par opération) refuse un retrait hors guichet',
    async () => {
      const before = await dbBalance(accA);
      await asRequest(() =>
        createRule(userId, {
          key: 'epargne.plafond_retrait',
          scopeType: 'produit',
          scopeId: productId,
          value: { parOperation: 5_000, journalier: null },
          status: 'actif',
        })
      );
      await expect(
        asRequest(() =>
          withdrawFromAccount({
            accountId: accA,
            amount: 10_000,
            channel: 'mobile_money',
            requestedBy: userId,
          })
        )
      ).rejects.toThrow(/plafond par opération/);
      expect(await dbBalance(accA)).toBe(before);
    }
  );
});

describe('épargne — transfert', () => {
  it.skipIf(!reachable)('transfère avec commission et garde la balance équilibrée', async () => {
    await asRequest(() =>
      transferBetweenAccounts({
        fromAccountId: accA,
        toAccountId: accB,
        amount: 10_000,
        fee: 500,
        requestedBy: userId,
      })
    );
    expect(await dbBalance(accA)).toBe(74_500);
    expect(await dbBalance(accB)).toBe(30_000);
    const g = await journalGap();
    expect(g.debit).toBeCloseTo(g.credit, 2);
    expect(await accountNet('762000')).toBe(-500);
  });

  it.skipIf(!reachable)('refuse un transfert dépassant le disponible', async () => {
    await expect(
      asRequest(() =>
        transferBetweenAccounts({
          fromAccountId: accB,
          toAccountId: accA,
          amount: 29_000,
          fee: 0,
          requestedBy: userId,
        })
      )
    ).rejects.toThrow(/insuffisant/);
  });
});

describe('épargne — intérêts', () => {
  it.skipIf(!reachable)('crédite les intérêts une seule fois par mois', async () => {
    const asOf = new Date(Date.UTC(2027, 0, 31));
    const first = await asRequest(() => accrueMonthlyInterest(asOf));
    expect(first.accounts).toBe(2);
    // Comptes créés « aujourd'hui » : prorata sur les jours restants du mois cible
    // (le mois cible est postérieur, donc mois complet : 31 jours).
    const expectedA = Math.round((74_500 * 3.65 * 31) / 100 / 365);
    const expectedB = Math.round((30_000 * 3.65 * 31) / 100 / 365);
    expect(first.total).toBe(expectedA + expectedB);
    expect(await dbBalance(accA)).toBe(74_500 + expectedA);
    const again = await asRequest(() => accrueMonthlyInterest(asOf));
    expect(again).toEqual({ accounts: 0, total: 0 });
    expect(await accountNet('661000')).toBe(expectedA + expectedB);
    const g = await journalGap();
    expect(g.debit).toBeCloseTo(g.credit, 2);
  });
});

describe('épargne — blocage et clôture', () => {
  it.skipIf(!reachable)('bloque un montant : le retrait ne peut l’entamer', async () => {
    const bal = await dbBalance(accB);
    await asRequest(() =>
      blockAmount({ accountId: accB, amount: bal - 6000, reason: 'Garantie crédit', actor: userId })
    );
    await expect(
      asRequest(() =>
        withdrawFromAccount({
          accountId: accB,
          amount: 7_000,
          channel: 'virement',
          requestedBy: userId,
        })
      )
    ).rejects.toThrow(/insuffisant/);
    await expect(
      asRequest(() => blockAmount({ accountId: accB, amount: 1000, reason: '', actor: userId }))
    ).rejects.toThrow(/motif/);
  });

  it.skipIf(!reachable)(
    'refuse la clôture tant qu’un montant est bloqué, puis clôture',
    async () => {
      await expect(
        asRequest(() =>
          closeAccount({ accountId: accB, reason: 'Départ du client', actor: userId })
        )
      ).rejects.toThrow(/bloqué/);
      const bal = await dbBalance(accB);
      await asRequest(() =>
        unblockAmount({
          accountId: accB,
          amount: bal - 6000,
          reason: 'Fin garantie',
          actor: userId,
        })
      );
      await expect(
        asRequest(() =>
          closeAccount({ accountId: accB, reason: 'Départ du client', actor: userId })
        )
      ).rejects.toThrow(/solde n’est pas nul/);
      const cashBefore = await cashNet(registerId);
      const res = await asRequest(() =>
        closeAccount({
          accountId: accB,
          reason: 'Départ du client',
          actor: userId,
          payout: { channel: 'guichet', registerId },
        })
      );
      expect(res.status).toBe('cloture');
      expect(res.paidOut).toBe(bal);
      expect(await dbBalance(accB)).toBe(0);
      expect(await cashNet(registerId)).toBe(cashBefore - bal);
      const g = await journalGap();
      expect(g.debit).toBeCloseTo(g.credit, 2);
      await expect(
        asRequest(() =>
          depositToAccount({
            accountId: accB,
            amount: 1000,
            channel: 'virement',
            requestedBy: userId,
          })
        )
      ).rejects.toThrow(/clôturé/);
      const ev = await admin.query<{ type: string }>(
        `SELECT type FROM savings_account_events WHERE account_id = $1 ORDER BY created_at`,
        [accB]
      );
      expect(ev.rows.map(e => e.type)).toEqual(['ouverture', 'blocage', 'deblocage', 'cloture']);
    }
  );
});
