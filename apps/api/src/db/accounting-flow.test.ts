// Tests d'intégration D5 — parcours comptable complet et garde-fous :
//  1. saisie → validation → contre-passation : balance toujours équilibrée ;
//  2. un brouillon n'entre pas dans la balance ni les états ;
//  3. refus : brouillon / contre-passation / double contre-passation ;
//  4. refus : ligne mixte, montant nul, journal inconnu, période clôturée ;
//  5. postInternalTransferEntry renseigne la structure (RLS) ;
//  6. compte bancaire en double → 409.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createBankAccount,
  createManualEntry,
  financialStatements,
  generalBalance,
  generalLedger,
  listChartAccounts,
  postInternalTransferEntry,
  reverseEntry,
  validateManualEntry,
} from '../accounting/service.js';

import { requestContext } from './context.js';
import {
  createStructureRow,
  createUser,
  operatorId,
  resetBusinessData,
} from './operator-fixtures.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;
let agenceId: string;
let userId: string;

async function asRequest<T>(fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [agenceId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
  try {
    const out = await requestContext.run(client, fn);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

const lines = (amount: number) => [
  { accountCode: '531000', debit: amount, structureId: undefined },
  { accountCode: '471000', credit: amount },
];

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
  agenceId = await createStructureRow(admin, 'Agence Flow', 'agence', undefined, 'Dakar');
  userId = await createUser(admin, 'flow@test.test', 'hash', agenceId);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`DELETE FROM accounting_periods WHERE year = 2001`);
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('Comptabilité D5 — parcours et garde-fous', () => {
  it('saisie → validation → contre-passation : balance équilibrée à chaque étape', async () => {
    if (!reachable) return;
    await asRequest(async () => {
      const draft = await createManualEntry({
        entryDate: new Date(),
        lines: lines(5000),
        createdBy: userId,
      });
      expect(draft.status).toBe('brouillon');

      // Le brouillon n'est pas comptabilisé.
      let bal = await generalBalance();
      expect(bal.totalDebit).toBe(0);
      expect(bal.balanced).toBe(true);

      // Un brouillon ne se contre-passe pas.
      await expect(reverseEntry(draft.id, userId)).rejects.toThrow(/brouillon/i);

      await validateManualEntry(draft.id, userId);
      bal = await generalBalance();
      expect(bal.totalDebit).toBe(5000);
      expect(bal.balanced).toBe(true);
      const ledger = await generalLedger('531000');
      expect(ledger.balance).toBe(5000);

      const rev = await reverseEntry(draft.id, userId, 'Erreur de saisie');
      expect(rev.entryNo).toMatch(/^EC-/);
      bal = await generalBalance();
      expect(bal.balanced).toBe(true);
      expect(bal.accounts.every(a => a.soldeDebiteur === 0 && a.soldeCrediteur === 0)).toBe(true);
      const st = await financialStatements();
      expect(st.resultat.resultat).toBe(0);

      await expect(reverseEntry(draft.id, userId)).rejects.toThrow(/déjà contre-passée/i);
      await expect(reverseEntry(rev.id, userId)).rejects.toThrow(/contre-passation/i);
    });
  });

  it('refuse les saisies invalides (ligne mixte, nulle, journal, déséquilibre)', async () => {
    if (!reachable) return;
    await asRequest(async () => {
      await expect(
        createManualEntry({
          entryDate: new Date(),
          lines: [
            { accountCode: '531000', debit: 10, credit: 10 },
            { accountCode: '471000', credit: 0, debit: 0 },
          ],
        })
      ).rejects.toThrow(/strictement positif/);
      await expect(
        createManualEntry({ journal: 'xx', entryDate: new Date(), lines: lines(10) })
      ).rejects.toThrow(/Journal/);
      await expect(
        createManualEntry({
          entryDate: new Date(),
          lines: [
            { accountCode: '531000', debit: 10 },
            { accountCode: '471000', credit: 9 },
          ],
        })
      ).rejects.toThrow(/déséquilibrée/);
    });
  });

  it('refuse une écriture dans une période clôturée', async () => {
    if (!reachable) return;
    await admin.query(
      `INSERT INTO accounting_periods (year, month, status) VALUES (2001, 3, 'cloturee')
       ON CONFLICT DO NOTHING`
    );
    await asRequest(async () => {
      await expect(
        createManualEntry({ entryDate: new Date('2001-03-15'), lines: lines(10) })
      ).rejects.toThrow(/clôturée/);
      const ok = await createManualEntry({ entryDate: new Date('2001-04-15'), lines: lines(10) });
      expect(ok.status).toBe('brouillon');
    });
  });

  it('postInternalTransferEntry renseigne la structure de la requête (RLS)', async () => {
    if (!reachable) return;
    const id = await asRequest(async () => {
      const res = await postInternalTransferEntry({
        transferId: crypto.randomUUID(),
        amount: 1000,
        fee: 50,
        createdBy: userId,
        entryDate: new Date(),
      });
      return res.id;
    });
    const r = await admin.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM journal_lines WHERE entry_id = $1 AND structure_id = $2`,
      [id, agenceId]
    );
    expect(Number(r.rows[0].n)).toBe(3);
  });

  it('compte bancaire en double → 409 ; plan comptable lisible', async () => {
    if (!reachable) return;
    await asRequest(async () => {
      const a = await createBankAccount({
        accountNo: 'FLOW-1',
        bankName: 'B',
        label: 'L',
        chartAccountCode: '521000',
      });
      expect(a.id).not.toBe('');
      const chart = await listChartAccounts();
      expect(chart.some(c => c.code === '531000')).toBe(true);
      await expect(
        createBankAccount({
          accountNo: 'FLOW-1',
          bankName: 'B',
          label: 'L',
          chartAccountCode: '521000',
        })
      ).rejects.toThrow(/existe déjà/);
    });
  });
});
