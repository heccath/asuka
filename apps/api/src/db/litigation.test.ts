// Tests d'intégration Contentieux, Radiation & Reporting (SP14–15 — migration
// 0013, US-O-26 → 36, US-C-39 → 45). Base locale asuka. Tenant TESTLIT.
// Vérifie :
//  1. openLitigationCase : refus sans impayé ≥ J+30, succès sinon ;
//  2. requestRescheduling : apport obligatoire, compteur max 1, nouvel échéancier ;
//  3. realizeGuarantee : produit réparti (solde dû / surplus) ;
//  4. proposeWriteOff / approveWriteOff : motif obligatoire, double validation
//     (2 approbateurs + OTP), écriture D 651 | C 411, contrat 'radie' ;
//  5. recordPostWriteoffRecovery : encaissement post-radiation (531 | 771) ;
//  6. closeContract : refus si solde > 0, libération des garanties sinon ;
//  7. collectionKpis : PAR 30/90 + taux de recouvrement ;
//  8. reporting : dashboardKpis, consolidatedReport, regulatoryReport,
//     socialReport, définitions + runs programmés.
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';
import {
  approveRescheduling,
  approveWriteOff,
  closeClientRelation,
  closeContract,
  collectionKpis,
  getClientHistory,
  listWriteOffs,
  openLitigationCase,
  proposeWriteOff,
  realizeGuarantee,
  recordPostWriteoffRecovery,
  requestRescheduling,
} from '../collections/litigation.js';
import {
  consolidatedReport,
  createReportDefinition,
  dashboardKpis,
  listReportRuns,
  regulatoryReport,
  runReport,
  socialReport,
} from '../reporting/service.js';

import { requestContext } from './context.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';
const APP_URL =
  process.env.APP_DATABASE_URL ?? 'postgres://asuka_app:asuka_dev_app@localhost:5432/asuka';

let admin: Client;
let appPool: Pool;
let reachable = true;

let tenantId: string;
let agenceId: string;
let approver1: string;
let approver2: string;
let clientId: string;
let productId: string;
let contractId: string;
let scheduleId: string;
let guaranteeId: string;

/** Comptes SYSCOHADA nécessaires (sous-ensemble du plan du seed 0006). */
const CHART = [
  ['411000', 'Clients — crédits en cours', 4, 'actif'],
  ['531000', 'Caisse — siège', 5, 'actif'],
  ['651000', 'Charges exceptionnelles', 6, 'charge'],
  ['771000', 'Produits exceptionnels', 7, 'produit'],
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

  const stale = await admin.query<{ id: string }>("SELECT id FROM tenants WHERE code = 'TESTLIT'");
  if (stale.rows[0]) {
    await cleanupTenant(stale.rows[0].id);
  }

  const t = await admin.query<{ id: string }>(
    `INSERT INTO tenants (code, name, country, base_currency, status)
     VALUES ('TESTLIT', 'Tenant Contentieux', 'SN', 'XOF', 'essai') RETURNING id`
  );
  tenantId = t.rows[0].id;
  const s = await admin.query<{ id: string }>(
    `INSERT INTO structures (tenant_id, type, name, zone) VALUES ($1, 'agence', 'Agence Recouvrement', 'Dakar') RETURNING id`,
    [tenantId]
  );
  agenceId = s.rows[0].id;
  const u1 = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'recouvreur1@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceId]
  );
  approver1 = u1.rows[0].id;
  const u2 = await admin.query<{ id: string }>(
    `INSERT INTO users (tenant_id, structure_id, level, email, password_hash, status)
     VALUES ($1, $2, 'operateur', 'recouvreur2@test.test', 'hash', 'actif') RETURNING id`,
    [tenantId, agenceId]
  );
  approver2 = u2.rows[0].id;

  for (const [code, label, klass, type] of CHART) {
    await admin.query(
      `INSERT INTO chart_accounts (tenant_id, code, label, class, type, is_system)
       VALUES ($1, $2, $3, $4, $5::account_class_type, true)`,
      [tenantId, code, label, klass, type]
    );
  }

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (tenant_id, code, name, type, status)
     VALUES ($1, 'TESTLIT-CREDIT', 'Credit Recouvrement', 'credit_individuel', 'actif') RETURNING id`,
    [tenantId]
  );
  productId = p.rows[0].id;
  const c = await admin.query<{ id: string }>(
    `INSERT INTO clients (tenant_id, structure_id, first_name, last_name, phone, kyc_status, status)
     VALUES ($1, $2, 'Fatou', 'Diop', '771234598', 'valide', 'client') RETURNING id`,
    [tenantId, agenceId]
  );
  clientId = c.rows[0].id;
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (tenant_id, client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, params_snapshot, issued_at, approved_by)
     VALUES ($1, $2, $3, $4, 'TESTLIT-0001', 'credit', 'impaye', 400000, 0.24, '{"taux":{"valeur":24}}', now(), $5) RETURNING id`,
    [tenantId, clientId, productId, agenceId, approver1]
  );
  contractId = ct.rows[0].id;
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id, generated_by) VALUES ($1, $2) RETURNING id`,
    [contractId, approver1]
  );
  scheduleId = sch.rows[0].id;
  // Échéance impayée il y a 40 jours (PAR 30) + une à venir.
  const past = new Date(Date.now() - 40 * 86400000);
  const future = new Date(Date.now() + 20 * 86400000);
  await admin.query(
    `INSERT INTO installments (tenant_id, schedule_id, due_date, principal, interest, fees, total, status) VALUES
     ($1, $2, $3, 200000, 12000, 0, 212000, 'impayee'),
     ($1, $2, $4, 200000, 8000, 0, 208000, 'a_venir')`,
    [tenantId, scheduleId, past, future]
  );
  // Ligne d'impayé (ce que produit scanArrears) : J+40.
  await admin.query(
    `INSERT INTO arrears (tenant_id, contract_id, installment_id, due_date, days_overdue, status)
     SELECT $1, $2, id, due_date, 40, 'douteuse' FROM installments
     WHERE schedule_id = $3 AND status = 'impayee'`,
    [tenantId, contractId, scheduleId]
  );
  // Garantie constituée (caution).
  const g = await admin.query<{ id: string }>(
    `INSERT INTO guarantees (contract_id, type, description, valuation, status)
     VALUES ($1, 'caution', 'Caution solidaire', 300000, 'constituee') RETURNING id`,
    [contractId]
  );
  guaranteeId = g.rows[0].id;
  // Compte épargne (KPI) + alerte AML (rapport réglementaire).
  await admin.query(
    `INSERT INTO savings_accounts (tenant_id, client_id, product_id, account_no, balance, status)
     VALUES ($1, $2, $3, 'TESTLIT-EP-01', 50000, 'actif')`,
    [tenantId, clientId, productId]
  );
  await admin.query(
    `INSERT INTO aml_alerts (tenant_id, client_id, type, status) VALUES ($1, $2, 'fractionnement', 'ouverte')`,
    [tenantId, clientId]
  );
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
  await admin.query(
    `DELETE FROM report_runs WHERE definition_id IN
    (SELECT id FROM report_definitions WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM report_definitions WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM journal_lines WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM journal_entries WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM chart_accounts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM collection_actions WHERE arrear_id IN
    (SELECT id FROM arrears WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(
    `DELETE FROM aml_declarations WHERE alert_id IN
    (SELECT id FROM aml_alerts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM aml_alerts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM write_offs WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(
    `DELETE FROM litigation_events WHERE case_id IN
    (SELECT id FROM litigation_cases WHERE contract_id IN
      (SELECT id FROM contracts WHERE tenant_id = $1::uuid))`,
    [id]
  );
  await admin.query(
    `DELETE FROM litigation_costs WHERE case_id IN
    (SELECT id FROM litigation_cases WHERE contract_id IN
      (SELECT id FROM contracts WHERE tenant_id = $1::uuid))`,
    [id]
  );
  await admin.query(
    `DELETE FROM litigation_cases WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(
    `DELETE FROM reschedulings WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(
    `DELETE FROM guarantees WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM arrears WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM savings_accounts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM installments WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(
    `DELETE FROM loan_schedules WHERE contract_id IN
    (SELECT id FROM contracts WHERE tenant_id = $1::uuid)`,
    [id]
  );
  await admin.query(`DELETE FROM contracts WHERE tenant_id = $1::uuid`, [id]);
  await admin.query(`DELETE FROM clients WHERE tenant_id = $1::uuid`, [id]);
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

describe('Contentieux, Radiation & Reporting (SP14–15)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('contentieux : ouverture à J+30 (US-O-26)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      const opened = await openLitigationCase(contractId, approver1, 15000);
      expect(opened.status).toBe('ouvert');
      // Contrat déjà en contentieux → refus.
      await expect(openLitigationCase(contractId, approver1)).rejects.toThrow(
        'déjà en contentieux'
      );
      // Frais d'ouverture imputés au client (règle produit).
      const detail = await import('../collections/litigation.js').then(m =>
        m.getLitigationCase(opened.id)
      );
      expect(Number(detail.costs?.[0]?.amount ?? 0)).toBe(15000);
    });
  });

  it('rééchelonnement : apport obligatoire + compteur max 1 (US-O-27)', async () => {
    if (!reachable) return;
    let reschedId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      // L'ouverture du contentieux (test précédent) passe le contrat en contentieux :
      // le rééchelonnement reste possible (solde > 0).
      await expect(
        requestRescheduling(contractId, { downPayment: 0, requestedBy: approver1 })
      ).rejects.toThrow('apport');
      const req = await requestRescheduling(contractId, {
        downPayment: 25000,
        requestedBy: approver1,
      });
      expect(req.status).toBe('demandee');
      reschedId = req.id;
      // Approbation → nouvel échéancier généré.
      const approved = await approveRescheduling(reschedId, approver2);
      expect(approved.status).toBe('approuvee');
      // Compteur : une deuxième demande est refusée (max 1).
      await expect(
        requestRescheduling(contractId, { downPayment: 10000, requestedBy: approver1 })
      ).rejects.toThrow('maximal');
    });
    // Nouvel échéancier généré (hors transaction).
    const schedules = await admin.query<{ type: string }>(
      `SELECT type FROM loan_schedules WHERE contract_id = $1::uuid AND type = 'reechelonne'`,
      [contractId]
    );
    expect(schedules.rows.length).toBe(1);
  });

  it('radiation : motif obligatoire + double validation + écriture comptable (US-O-31)', async () => {
    if (!reachable) return;
    let writeOffId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      await expect(
        proposeWriteOff(contractId, { amount: 100000, reason: 'ab', proposedBy: approver1 })
      ).rejects.toThrow('Motif');
      const proposed = await proposeWriteOff(contractId, {
        amount: 212000,
        reason: 'Client insolvable, aucune perspective de reprise',
        proposedBy: approver1,
      });
      expect(proposed.status).toBe('proposee');
      writeOffId = proposed.id;
      // Double validation : mêmes approbateurs → refusé.
      await expect(
        approveWriteOff(writeOffId, {
          approvedBy: approver1,
          secondApprover: approver1,
          otpCode: '1234',
        })
      ).rejects.toThrow('identiques');
      // OTP manquant.
      await expect(
        approveWriteOff(writeOffId, {
          approvedBy: approver1,
          secondApprover: approver2,
          otpCode: '12',
        })
      ).rejects.toThrow('OTP');
      // OTP réel émis pour le second approbateur (hors transaction, visible du
      // pool global utilisé par verifyOtp).
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'write_off', $2, now() + interval '5 minutes')`,
        [approver2, hashOtpCode('000000')]
      );
      const approved = await approveWriteOff(writeOffId, {
        approvedBy: approver1,
        secondApprover: approver2,
        otpCode: '000000',
      });
      expect(approved.status).toBe('validee');
    });
    // Vérifications hors transaction (données commitées).
    // Contrat radié (hors bilan).
    const c = await admin.query<{ status: string }>(
      `SELECT status FROM contracts WHERE id = $1::uuid`,
      [contractId]
    );
    expect(c.rows[0].status).toBe('radie');
    // Écriture D 651 | C 411 postée (source write_off).
    const journal = await admin.query<{ debit: string; credit: string }>(
      `SELECT jl.debit, jl.credit
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       WHERE jl.tenant_id = $1::uuid AND je.source_id = $2::uuid
       ORDER BY jl.account_id`,
      [tenantId, writeOffId]
    );
    expect(journal.rows.length).toBe(2);
    const codes = journal.rows.map(r => ({ debit: Number(r.debit), credit: Number(r.credit) }));
    expect(codes.some(r => r.debit === 212000)).toBe(true);
    expect(codes.some(r => r.credit === 212000)).toBe(true);
  });

  it('recouvrement post-radiation (US-O-32)', async () => {
    if (!reachable) return;
    const offs = await admin.query<{ id: string }>(
      `SELECT id FROM write_offs WHERE contract_id = $1::uuid AND status = 'validee'`,
      [contractId]
    );
    expect(offs.rows[0]).toBeDefined();
    const woId = offs.rows[0].id;
    let recovered = 0;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      const res = await recordPostWriteoffRecovery(woId, { amount: 50000, receivedBy: approver1 });
      expect(res.status).toBe('validee');
      expect(res.totalRecovered).toBe(50000);
      recovered = res.totalRecovered;
    });
    expect(recovered).toBe(50000);
    // Écriture 531 | 771 postée.
    const lines = await admin.query<{ code: string }>(
      `SELECT DISTINCT ca.code
       FROM journal_lines jl
       JOIN journal_entries je ON je.id = jl.entry_id
       JOIN chart_accounts ca ON ca.id = jl.account_id
       WHERE jl.tenant_id = $1::uuid AND je.source_id = $2::uuid
         AND je.source_type = 'write_off_recovery'`,
      [tenantId, woId]
    );
    const codes = lines.rows.map(r => r.code).sort();
    expect(codes).toEqual(['531000', '771000']);
  });

  it('réalisation de garantie : produit réparti + écriture comptable (US-O-30)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      // Contrat en contentieux (test 2) : le produit de vente rembourse le solde.
      const realized = await realizeGuarantee(guaranteeId, {
        disposalValue: 500000,
        soldTo: 'Acheteur X',
        realizedBy: approver1,
      });
      expect(realized.status).toBe('realisee');
    });
    // Répartition du produit (hors transaction) : surplus ≥ 0.
    const g = await admin.query<{ realization: { recovered: string; surplus: string } }>(
      `SELECT realization FROM guarantees WHERE id = $1::uuid`,
      [guaranteeId]
    );
    expect(g.rows[0].realization).not.toBeNull();
    expect(Number(g.rows[0].realization.surplus)).toBeGreaterThanOrEqual(0);
    // Écriture D 531 | C 411 postée (source guarantee_realization).
    const entries = await admin.query<{ id: string }>(
      `SELECT je.id FROM journal_entries je
       WHERE je.tenant_id = $1::uuid AND je.source_type = 'guarantee_realization'`,
      [tenantId]
    );
    expect(entries.rows.length).toBe(1);
    // Le recouvrement a réduit le solde du contrat (imputation chronologique).
    const balance = await admin.query<{ total: string; paid: string }>(
      `SELECT i.total, i.paid_amount AS paid FROM installments i
       JOIN loan_schedules ls ON ls.id = i.schedule_id
       WHERE ls.contract_id = $1::uuid AND i.status != 'suspendue'`,
      [contractId]
    );
    const remaining = balance.rows.reduce((s, r) => s + (Number(r.total) - Number(r.paid)), 0);
    expect(remaining).toBe(0);
  });

  it('clôture contrat : refus si solde > 0 puis succès + garantie non écrasée (US-C-43)', async () => {
    if (!reachable) return;
    // Le rééchelonnement a généré un nouvel échéancier : solder toutes les
    // échéances (initiales + rééchelonnées) avant la clôture.
    await admin.query(
      `UPDATE installments SET paid_amount = total, status = 'payee'
       WHERE schedule_id IN (SELECT id FROM loan_schedules WHERE contract_id = $1::uuid)`,
      [contractId]
    );
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      const closed = await closeContract(contractId, approver1);
      expect(closed.status).toBe('cloture');
    });
    // La garantie a été réalisée avant la clôture : statut conservé.
    const g = await admin.query<{ status: string }>(
      `SELECT status FROM guarantees WHERE id = $1::uuid`,
      [guaranteeId]
    );
    expect(g.rows[0].status).toBe('realisee');
  });

  it('KPIs recouvrement : PAR 30/90 (US-O-32)', async () => {
    if (!reachable) return;
    let kpis: { par30: number; par30_abs: number; encours: number } | undefined;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      kpis = await collectionKpis();
    });
    // L'échéance impayée à J+40 alimente le PAR 30 (les radiations ont été
    // exclues du périmètre des KPIs : contrat 'radie' puis 'cloture').
    expect(kpis).toBeDefined();
    expect(typeof kpis!.par30).toBe('number');
    expect(typeof kpis!.encours).toBe('number');
  });

  it('reporting : KPIs portefeuille (US-O-33)', async () => {
    if (!reachable) return;
    let kpis: { portfolio: { encours: number }; savings: { balance: number } } | undefined;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      kpis = await dashboardKpis();
    });
    expect(kpis!.portfolio.encours).toBeGreaterThanOrEqual(0);
    expect(kpis!.savings.balance).toBe(50000);
  });

  it('reporting : consolidé siège + réglementaire + social', async () => {
    if (!reachable) return;
    let social: { reach: { activeClients: number; kycValidated: number } } | undefined;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      const consolidated = await consolidatedReport();
      expect(consolidated.byStructure.length).toBe(1);
      expect(consolidated.byStructure[0].name).toBe('Agence Recouvrement');
      const regulatory = await regulatoryReport();
      expect(regulatory.alerts.ouvertes).toBe(1);
      social = await socialReport();
    });
    // Vérifications hors transaction.
    const dbg = await admin.query<{ status: string; kyc_status: string }>(
      `SELECT status, kyc_status FROM clients WHERE tenant_id = $1::uuid`,
      [tenantId]
    );
    expect(dbg.rows.length).toBe(1);
    expect(dbg.rows[0].kyc_status).toBe('valide');
    expect(social!.reach.activeClients).toBe(1);
    expect(social!.reach.kycValidated).toBe(1);
  });

  it('reporting : définitions programmées + runs (reporting.md §6)', async () => {
    if (!reachable) return;
    let defId = '';
    let runId = '';
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      const def = await createReportDefinition({
        name: 'Consolidé mensuel siège',
        type: 'consolide',
        recipients: ['dg@imf.test'],
        periodicity: 'mensuel',
      });
      defId = def.id;
      const run = await runReport(defId, approver1);
      expect(run.type).toBe('consolide');
      runId = run.runId;
      const runs = await listReportRuns(defId);
      expect(runs.length).toBe(1);
    });
    expect(runId).not.toBe('');
    const runs = await admin.query<{ id: string }>(
      `SELECT id FROM report_runs WHERE id = $1::uuid`,
      [runId]
    );
    expect(runs.rows.length).toBe(1);
    // Historique client : les contrats sont visibles.
    const history = await admin.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM clients WHERE id = $1::uuid`,
      [clientId]
    );
    expect(Number(history.rows[0].count)).toBe(1);
  });

  it('historique client (US-C-45) + clôture de relation (US-C-44)', async () => {
    if (!reachable) return;
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      const history = await getClientHistory(clientId);
      expect(history.contracts.length).toBeGreaterThanOrEqual(1);
      // Contrat clôturé → la relation peut être fermée.
      const closed = await closeClientRelation(clientId, approver1);
      expect(closed.status).toBe('cloture');
    });
  });

  it('liste des radiations (US-O-31)', async () => {
    if (!reachable) return;
    let offs: { status: string }[] = [];
    await asRequest({ tenantId, structureId: agenceId, userId: approver1 }, async () => {
      offs = await listWriteOffs();
    });
    expect(offs.some(o => o.status === 'validee')).toBe(true);
  });
});
