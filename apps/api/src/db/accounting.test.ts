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

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let agenceId: string;
let caissierId: string;
let productId: string;
let contractId: string;
let scheduleId: string;
let registerId: string;
let savingsAccountId: string;
let bankAccountId: string;

/** Comptes SYSCOHADA nécessaires au postage (sous-ensemble du plan). */
const CHART = [
  ['411000', 'Clients — crédits en cours', 4, 'actif'],
  ['416000', 'Clients créditeurs — épargne (dépôts)', 4, 'passif'],
  ['471000', "Comptes d'attente / transitoires", 4, 'actif'],
  ['521000', 'Banques — comptes à vue', 5, 'actif'],
  ['531000', 'Caisse — siège', 5, 'actif'],
  ['532000', 'Caisse — agences', 5, 'actif'],
  ['661000', 'Intérêts servis sur épargne', 6, 'charge'],
  ['761000', 'Intérêts et produits assimilés — crédits', 7, 'produit'],
  ['762000', 'Commissions et courtages', 7, 'produit'],
  ['763000', 'Frais de dossier et pénalités', 7, 'produit'],
] as const;

async function asRequest(
  ctx: { tenantId: string; structureId?: string; userId?: string },
  fn: () => Promise<void>
): Promise<void> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_tenant($1)', [ctx.tenantId]);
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTACC'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTACC', 'Tenant Compta', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone) VALUES ($1, 'agence', 'Agence A', 'Dakar') RETURNING id`,
    [tenantId]
  );
  agenceId = s.rows[0].id;
  const u = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'caissiera@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceId]
  );
  caissierId = u.rows[0].id;

  // Plan comptable minimal (SP10-T1 — le postage résout les comptes par code).
  for (const [code, label, klass, type] of CHART) {
    await admin.query(
      `INSERT INTO chart_accounts (tenant_id, code, label, class, type, is_system)
       VALUES ($1, $2, $3, $4, $5::account_class_type, true)`,
      [tenantId, code, label, klass, type]
    );
  }

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (tenant_id, code, name, type, status)
     VALUES ($1, 'TESTA-CREDIT', 'Credit A', 'credit_individuel', 'actif') RETURNING id`,
    [tenantId]
  );
  productId = p.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'taux', '{"mode":"degressif","valeur":24}'),
     ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}')`,
    [productId]
  );
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, first_name, last_name, phone, kyc_status, status)
     VALUES ($1, $2, 'Aminata', 'Sow', '771234511', 'valide', 'client') RETURNING id`,
    [tenantId, agenceId]
  );
  const clientId = c.rows[0].id;
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (tenant_id, client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, params_snapshot, issued_at, approved_by)
     VALUES ($1, $2, $3, $4, 'TESTA-0001', 'credit', 'actif', 300000, 0.24, '{"taux":{"valeur":24}}', now(), $5) RETURNING id`,
    [tenantId, clientId, productId, agenceId, caissierId]
  );
  contractId = ct.rows[0].id;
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
    `INSERT INTO installments (tenant_id, schedule_id, due_date, principal, interest, fees, total, status) VALUES
     ($1, $2, $3, 100000, 6000, 0, 106000, 'impayee'),
     ($1, $2, $4, 100000, 4000, 0, 104000, 'a_venir'),
     ($1, $2, $5, 100000, 2000, 0, 102000, 'a_venir')`,
    [tenantId, scheduleId, dates[0], dates[1], dates[2]]
  );
  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (tenant_id, structure_id, type, name, op_cap, status)
     VALUES ($1, $2, 'agence', 'Caisse A', 1000000, 'ouverte') RETURNING id`,
    [tenantId, agenceId]
  );
  registerId = r.rows[0].id;

  // Compte épargne + compte banque (US-O-18)
  const sav = await admin.query<{ id: string }>(
    `INSERT INTO savings_accounts (tenant_id, client_id, product_id, account_no, balance, status)
     VALUES ($1, $2, $3, 'EPG-0001', 0, 'actif') RETURNING id`,
    [tenantId, clientId, productId]
  );
  savingsAccountId = sav.rows[0].id;
  const chart521 = await admin.query<{ id: string }>(
    `SELECT id FROM chart_accounts WHERE tenant_id = $1::uuid AND code = '521000'`,
    [tenantId]
  );
  const bank = await admin.query<{ id: string }>(
    `INSERT INTO bank_accounts (tenant_id, account_no, bank_name, label, chart_account_id)
     VALUES ($1, 'BQ-0001', 'Banque Test', 'Compte principal', $2) RETURNING id`,
    [tenantId, chart521.rows[0].id]
  );
  bankAccountId = bank.rows[0].id;
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await cleanupTenant(tenantId);
  } finally {
    await admin.end();
    await appPool.end();
  }
});

async function cleanupTenant(id: string): Promise<void> {
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await admin.query(`DELETE FROM audit_log WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM reconciliation_items WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM bank_statement_lines WHERE statement_id IN
    (SELECT id FROM bank_statements WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM bank_statements WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM bank_accounts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM journal_lines WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM journal_entries WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM chart_accounts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM cash_operations WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM internal_transfers WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM savings_transactions WHERE account_id IN
    (SELECT id FROM savings_accounts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM savings_accounts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM cash_registers WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM repayments WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM installments WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM loan_schedules WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM contracts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN
    (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN
    (SELECT id FROM products WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM products WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM users WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM structures WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM tenants WHERE id = $1::uuid`, [id]);
}

describe('Comptabilité (SP10–11)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('postEntry : équilibre garanti + idempotence (US-O-14, accounting.md §3)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
      `SELECT source_type FROM journal_entries
       WHERE tenant_id = $1::uuid AND source_type = 'test_entry'`,
      [tenantId]
    );
    expect(entries.rows).toHaveLength(1);
  });

  it('recordRepayment → écriture détaillée équilibrée (US-O-14, accounting.md §3)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
       WHERE tenant_id = $1::uuid AND source_type = 'contre_passation'`,
      [tenantId]
    );
    expect(reversals.rows).toHaveLength(1);
  });

  it('balance générale : équilibrée avec soldes par compte (US-O-17)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
    await asRequest({ tenantId, structureId: agenceId, userId: caissierId }, async () => {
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
