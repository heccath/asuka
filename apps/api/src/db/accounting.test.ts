// Tests d'intégration Comptabilité (SP10–11 — migration 0011, US-O-14 → 18, 21).
// Base locale asuka. Scénario : tenant TESTACC, agence, caissier, produit, contrat
// avec échéancier, caisse, plan comptable minimal.
// Vérifie :
//  1. postEntry : équilibre garanti + idempotence (une opération = une pièce) ;
//  2. recordRepayment → écriture automatique détaillée (D caisse | C 411+761+763) ;
//  3. depositSavings → D caisse | C 416 ;
//  4. createManualEntry déséquilibrée → refusée (US-O-16) ;
//  5. reverseEntry : contre-passation + originale 'contre_passee' (US-O-15) ;
//  6. generalBalance : balance équilibrée (US-O-17) ;
//  7. exportFec : lignes et en-têtes normalisés (US-O-21) ;
//  8. importBankStatement + reconcileStatement : lettrage des mouvements.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createManualEntry,
  exportFec,
  generalBalance,
  importBankStatement,
  listJournal,
  postEntry,
  reconcileStatement,
  reverseEntry,
  validateManualEntry,
} from '../accounting/service.js';
import { depositSavings, recordRepayment } from '../repayments/service.js';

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
let caissierId: string;
let productId: string;
let contractId: string;
let scheduleId: string;
let registerId: string;
let savingsAccountId: string;
let bankAccountId: string;

/** Contexte applicatif : structure + utilisateur (plus de tenant — ADR-007). */
async function asRequest(
  ctx: { structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  if (ctx.structureId) {
    await client.query('SELECT app_set_current_structure($1)', [ctx.structureId]);
  }
  if (ctx.userId) {
    await client.query('SELECT app_set_current_user($1)', [ctx.userId]);
  }
  try {
    await requestContext.run(client, fn);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  appPool = new Pool({ connectionString: APP_URL, max: 2, options: '-c timezone=UTC' }); // UTC : même référence de dates que le pool applicatif (BUG-1-002)

  // Opérateur unique (ADR-007) : purge globale. `chart_accounts` est un
  // référentiel préservé par le reset (seed 0006) — les comptes du test y sont
  // déjà présents, on ne les recrée pas.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE code = 'TESTA-CREDIT')`
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE code = 'TESTA-CREDIT')`
  );
  await admin.query(`DELETE FROM products WHERE code = 'TESTA-CREDIT'`);

  agenceId = await createStructureRow(admin, 'Agence A', 'agence', undefined, 'Dakar');
  caissierId = await createUser(admin, 'caissiera@test.test', 'hash', agenceId);

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('TESTA-CREDIT', 'Credit A', 'credit_individuel', 'actif') RETURNING id`
  );
  productId = p.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'taux', '{"mode":"degressif","valeur":24}'),
     ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}')`,
    [productId]
  );
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
     VALUES ($1, 'Aminata', 'Sow', '771234511', 'valide', 'client') RETURNING id`,
    [agenceId]
  );
  const clientId = c.rows[0].id;
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, params_snapshot, issued_at, approved_by)
     VALUES ($1, $2, $3, 'TESTA-0001', 'credit', 'actif', 300000, 0.24, '{"taux":{"valeur":24}}', now(), $4) RETURNING id`,
    [clientId, productId, agenceId, caissierId]
  );
  contractId = ct.rows[0].id;
  // BUG B22 (campagne de recette) : `recordRepayment` exige désormais un
  // décaissement réel (status 'execute') avant d'accepter un remboursement.
  await admin.query(
    `INSERT INTO disbursements (contract_id, gross_amount, net_amount, status) VALUES ($1, 300000, 300000, 'execute')`,
    [contractId]
  );
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id, generated_by) VALUES ($1, $2) RETURNING id`,
    [contractId, caissierId]
  );
  scheduleId = sch.rows[0].id;
  const dates = [
    new Date(Date.now() - 10 * 86400000),
    new Date(Date.now() + 20 * 86400000),
    new Date(Date.now() + 50 * 86400000),
  ];
  await admin.query(
    `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, status) VALUES
     ($1, $2, 100000, 6000, 0, 106000, 'impayee'),
     ($1, $3, 100000, 4000, 0, 104000, 'a_venir'),
     ($1, $4, 100000, 2000, 0, 102000, 'a_venir')`,
    [scheduleId, dates[0], dates[1], dates[2]]
  );
  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap, status)
     VALUES ($1, 'agence', 'Caisse A', 1000000, 'ouverte') RETURNING id`,
    [agenceId]
  );
  registerId = r.rows[0].id;

  // Compte épargne + compte banque (US-O-18)
  const sav = await admin.query<{ id: string }>(
    `INSERT INTO savings_accounts (client_id, product_id, account_no, balance, status)
     VALUES ($1, $2, 'EPG-0001', 0, 'actif') RETURNING id`,
    [clientId, productId]
  );
  savingsAccountId = sav.rows[0].id;
  // Le plan comptable est seedé (0006) : on relit le compte 521000.
  const chart521 = await admin.query<{ id: string }>(
    `SELECT id FROM chart_accounts WHERE code = '521000'`
  );
  const bank = await admin.query<{ id: string }>(
    `INSERT INTO bank_accounts (account_no, bank_name, label, chart_account_id)
     VALUES ('BQ-0001', 'Banque Test', 'Compte principal', $1) RETURNING id`,
    [chart521.rows[0].id]
  );
  bankAccountId = bank.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await resetBusinessData(admin);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

describe('Comptabilité (SP10–11)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('postEntry : équilibre garanti + idempotence (US-O-14, accounting.md §3)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const first = await postEntry({
        journal: 'caisse',
        entryDate: new Date(),
        sourceType: 'test_entry',
        sourceId: '00000000-0000-0000-0000-000000000001',
        lines: [
          { accountCode: '531000', debit: 1000, structureId: agenceId },
          { accountCode: '471000', credit: 1000, structureId: agenceId },
        ],
        createdBy: caissierId,
      });
      expect(first.status).toBe('validee');
      // Idempotence : le re-post renvoie la MÊME pièce (pas de doublon).
      const second = await postEntry({
        journal: 'caisse',
        entryDate: new Date(),
        sourceType: 'test_entry',
        sourceId: '00000000-0000-0000-0000-000000000001',
        lines: [
          { accountCode: '531000', debit: 1000, structureId: agenceId },
          { accountCode: '471000', credit: 1000, structureId: agenceId },
        ],
        createdBy: caissierId,
      });
      expect(second.id).toBe(first.id);
    });
    const entries = await admin.query<{ source_type: string }>(
      `SELECT source_type FROM journal_entries WHERE source_type = 'test_entry'`
    );
    expect(entries.rows).toHaveLength(1);
  });

  it('recordRepayment → écriture détaillée équilibrée (US-O-14, accounting.md §3)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const res = await recordRepayment({
        contractId,
        amount: 106_000,
        channel: 'guichet',
        registerId,
        requestedBy: caissierId,
      });
      expect(res.allocated.length).toBeGreaterThan(0);
      expect(res.excess).toBe(0);
      // La pièce est visible dans le journal 'caisse' (source = repayment).
      const journal = await listJournal({ journal: 'caisse' });
      const piece = journal.find(e => e.sourceType === 'repayment');
      expect(piece).toBeTruthy();
      const debit = piece!.lines.reduce((s, l) => s + Number(l.debit), 0);
      const credit = piece!.lines.reduce((s, l) => s + Number(l.credit), 0);
      expect(debit).toBeCloseTo(credit, 2);
      expect(debit).toBeCloseTo(106_000, 2);
      // Ventilation : au moins une ligne créditrice 'produits' (761 intérêts).
      const interestLine = piece!.lines.find(l => l.accountCode === '761000');
      expect(interestLine && Number(interestLine.credit)).toBeGreaterThan(0);
    });
  });

  it('depositSavings → D Caisse | C 416 (US-O-14)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      await depositSavings({
        accountId: savingsAccountId,
        amount: 25_000,
        channel: 'guichet',
        registerId,
        requestedBy: caissierId,
      });
      const journal = await listJournal({ journal: 'caisse' });
      const piece = journal.find(e => e.sourceType === 'savings_txn');
      expect(piece).toBeTruthy();
      const debit = piece!.lines.reduce((s, l) => s + Number(l.debit), 0);
      const credit = piece!.lines.reduce((s, l) => s + Number(l.credit), 0);
      expect(debit).toBeCloseTo(credit, 2);
      const epargneLine = piece!.lines.find(l => l.accountCode === '416000');
      expect(Number(epargneLine?.credit)).toBeCloseTo(25_000, 2);
    });
  });

  it('saisie manuelle : déséquilibrée refusée, équilibrée validable (US-O-16)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      await expect(
        createManualEntry({
          entryDate: new Date(),
          lines: [
            { accountCode: '531000', debit: 5000, structureId: agenceId },
            { accountCode: '471000', credit: 4000, structureId: agenceId }, // déséquilibre 1000
          ],
          createdBy: caissierId,
        })
      ).rejects.toThrow(/déséquilibrée/i);
      const draft = await createManualEntry({
        entryDate: new Date(),
        lines: [
          { accountCode: '531000', debit: 5000, structureId: agenceId },
          { accountCode: '471000', credit: 5000, structureId: agenceId },
        ],
        createdBy: caissierId,
      });
      expect(draft.status).toBe('brouillon');
      const validated = await validateManualEntry(draft.id, caissierId);
      expect(validated.status).toBe('validee');
    });
  });

  it('contre-passation : nouvelle pièce miroir, originale contre-passée (US-O-15)', async () => {
    if (!reachable) return;
    let pieceId = '';
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const piece = await postEntry({
        journal: 'operations_diverses',
        entryDate: new Date(),
        sourceType: 'test_reverse',
        sourceId: '00000000-0000-0000-0000-000000000002',
        lines: [
          { accountCode: '661000', debit: 1200, structureId: agenceId },
          { accountCode: '471000', credit: 1200, structureId: agenceId },
        ],
        createdBy: caissierId,
      });
      pieceId = piece.id;
      const reversal = await reverseEntry(piece.id, caissierId);
      expect(reversal.entryNo).toBeTruthy();
    });
    const original = await admin.query<{ status: string }>(
      `SELECT status FROM journal_entries WHERE id = $1::uuid`,
      [pieceId]
    );
    expect(original.rows[0].status).toBe('contre_passee');
    const reversals = await admin.query<{ source_type: string; entry_no: string }>(
      `SELECT source_type, entry_no FROM journal_entries
       WHERE source_type = 'contre_passation'`
    );
    expect(reversals.rows).toHaveLength(1);
  });

  it('balance générale : équilibrée avec soldes par compte (US-O-17)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const balance = await generalBalance();
      expect(balance.balanced).toBe(true);
      expect(balance.totalDebit).toBeCloseTo(balance.totalCredit, 2);
      expect(balance.accounts.length).toBeGreaterThan(0);
      const caisse = balance.accounts.find(a => a.code === '531000');
      expect(caisse).toBeTruthy();
      expect(caisse!.debit).toBeGreaterThan(0);
    });
  });

  it('export FEC : en-têtes et lignes normalisés (US-O-21, accounting.md §8.4)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const csv = await exportFec();
      const lines = csv.trim().split(/\r?\n/);
      expect(lines[0]).toContain('JournalCode');
      expect(lines[0]).toContain('CompteNum');
      expect(lines[0]).toContain('Debit');
      expect(lines[0]).toContain('Credit');
      expect(lines.length).toBeGreaterThan(1);
      // Lignes du remboursement présentes (compte 411 / 761)
      expect(csv).toContain('411000');
      expect(csv).toContain('761000');
    });
  });

  it('rapprochement bancaire : import + lettrage auto (US-O-18)', async () => {
    if (!reachable) return;
    let statementId = '';
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      // Relevé avec une ligne correspondant au dépôt banque (521) posté plus haut.
      const stmt = await importBankStatement({
        bankAccountId,
        periodStart: '2026-01-01',
        periodEnd: '2026-01-31',
        openingBalance: 0,
        closingBalance: 1000,
        csv: ['date;label;montant;ref', '2026-01-15;Depot especes;1000.00;'].join('\n'),
        importedBy: caissierId,
      });
      statementId = stmt.id;
      const res = await reconcileStatement(stmt.id, caissierId);
      expect(res.matched + res.pending).toBe(1);
    });
    if (statementId) {
      const items = await admin.query<{ status: string }>(
        `SELECT ri.status FROM reconciliation_items ri
         JOIN bank_statement_lines bsl ON bsl.id = ri.statement_line_id
         WHERE bsl.statement_id = $1::uuid`,
        [statementId]
      );
      expect(items.rows.length).toBe(1);
    }
  });
});
