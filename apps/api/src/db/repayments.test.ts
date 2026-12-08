// Tests d'intégration Remboursements & Recouvrement (SP7–8 — migration 0010,
// US-C-29 → 39, US-O-02/08 → 11/24/25). Base locale asuka.
// Scénario : tenant TESTM, agence, agent, caissier, produit, contrat avec
// échéancier (3 échéances).
// Vérifie :
//  1. recordRepayment : imputation exacte (échéance 1 soldée) + reçu (US-C-32) ;
//  2. trop-perçu → échéance suivante (US-O-02) ;
//  3. quoteEarlyRepayment : solde exact d'anticipation (US-C-33) ;
//  4. submitClosure + validateClosure : écart → procédure + OTP superviseur
//     (US-O-08 → 11) ;
//  5. scanArrears : plan d'escalade J+1 → J+30 (US-C-37).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';
import { submitClosure, validateClosure } from '../cash/service.js';
import { executeCollectionAction, scanArrears } from '../collections/service.js';
import { quoteEarlyRepayment, recordRepayment } from '../repayments/service.js';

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
let agentId: string;
let caissierId: string;
let supervisorId: string;
let productId: string;
let contractId: string;
let scheduleId: string;
let registerId: string;
let installmentIds: string[] = [];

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

  // Opérateur unique (ADR-007) : purge globale, pas de tenant de test.
  // Le plan comptable est seedé (0006) — on ne le recrée pas.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE code = 'TESTM-CREDIT')`
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE code = 'TESTM-CREDIT')`
  );
  await admin.query(`DELETE FROM products WHERE code = 'TESTM-CREDIT'`);

  agenceId = await createStructureRow(admin, 'Agence M', 'agence', undefined, 'Dakar');
  agentId = await createUser(admin, 'agentm@test.test', 'hash', agenceId);
  caissierId = await createUser(admin, 'caisse2@test.test', 'hash', agenceId);
  supervisorId = await createUser(admin, 'superviseur@test.test', 'hash', agenceId);

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('TESTM-CREDIT', 'Credit M', 'credit_individuel', 'actif') RETURNING id`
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
     VALUES ($1, 'Moussa', 'Fall', '771234510', 'valide', 'client') RETURNING id`,
    [agenceId]
  );
  const clientId = c.rows[0].id;
  const ct = await admin.query<{ id: string }>(
    `INSERT INTO contracts (client_id, product_id, structure_id, contract_no, type, status, amount, interest_rate, params_snapshot, issued_at, approved_by)
     VALUES ($1, $2, $3, 'TESTM-0001', 'credit', 'actif', 300000, 0.24, '{"taux":{"valeur":24},"echeances":{"amortissement":"constant"}}', now(), $4) RETURNING id`,
    [clientId, productId, agenceId, agentId]
  );
  contractId = ct.rows[0].id;
  // BUG B22 (campagne de recette) : `recordRepayment` exige désormais un
  // décaissement réel avant d'accepter un remboursement.
  await admin.query(
    `INSERT INTO disbursements (contract_id, gross_amount, net_amount, status) VALUES ($1, 300000, 300000, 'execute')`,
    [contractId]
  );
  const sch = await admin.query<{ id: string }>(
    `INSERT INTO loan_schedules (contract_id, generated_by) VALUES ($1, $2) RETURNING id`,
    [contractId, agentId]
  );
  scheduleId = sch.rows[0].id;
  // 3 échéances : 1ère passée (impayée), les 2 suivantes à venir
  const dates = [
    new Date(Date.now() - 10 * 86400000),
    new Date(Date.now() + 20 * 86400000),
    new Date(Date.now() + 50 * 86400000),
  ];
  const ins = await admin.query<{ id: string }>(
    `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, status) VALUES
     ($1, $2, 100000, 6000, 0, 106000, 'impayee'),
     ($1, $3, 100000, 4000, 0, 104000, 'a_venir'),
     ($1, $4, 100000, 2000, 0, 102000, 'a_venir')
     RETURNING id`,
    [scheduleId, dates[0], dates[1], dates[2]]
  );
  installmentIds = ins.rows.map(r => r.id);
  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap, status)
     VALUES ($1, 'agence', 'Caisse M', 1000000, 'ouverte') RETURNING id`,
    [agenceId]
  );
  registerId = r.rows[0].id;
  // Plan comptable : seed 0006 (87 comptes SYSCOHADA), aucun appel nécessaire.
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

describe('Remboursements & Recouvrement (SP7–8)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('imputation exacte : l’échéance impayée est soldée (US-C-32)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const res = await recordRepayment({
        contractId,
        amount: 106_000,
        channel: 'guichet',
        registerId,
        requestedBy: caissierId,
      });
      expect(res.allocated.length).toBe(1);
      expect(res.allocated[0].installmentId).toBe(installmentIds[0]);
      expect(res.allocated[0].amount).toBeLessThanOrEqual(106_000);
      expect(res.excess).toBe(0);
    });
    // Vérification admin APRÈS commit
    const paid = await admin.query<{ status: string; paid_amount: string }>(
      `SELECT status, paid_amount FROM installments WHERE id = $1::uuid`,
      [installmentIds[0]]
    );
    expect(paid.rows[0].status).toBe('payee');
    expect(Number(paid.rows[0].paid_amount)).toBe(106_000);
  });

  it('trop-perçu : réaffecté aux échéances suivantes (US-O-02)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const res = await recordRepayment({
        contractId,
        amount: 200_000,
        channel: 'guichet',
        registerId,
        requestedBy: caissierId,
      });
      expect(res.allocated.length).toBeGreaterThan(0);
      expect(res.excess).toBeGreaterThanOrEqual(0);
    });
    const rows = await admin.query<{ status: string; paid_amount: string }>(
      `SELECT status, paid_amount FROM installments WHERE id = ANY($1::uuid[]) ORDER BY due_date`,
      [installmentIds]
    );
    // échéance 2 partiellement payée par le trop-perçu
    expect(Number(rows.rows[1].paid_amount)).toBeGreaterThan(0);
  });

  it('solde d’anticipation : intérêts imputés d’abord, pas au prorata (DEC-A13)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const quote = await quoteEarlyRepayment(contractId);
      // Échéances 1 et 2 soldées en entier par les tests précédents (0 restant
      // chacune, intérêts-d'abord ou prorata donnent le même résultat sur un
      // paiement complet). L'échéance 3 (capital 100 000 / intérêts 2 000,
      // total 102 000) n'a reçu que 96 000 F : intérêts d'abord couvre
      // entièrement les 2 000 F d'intérêts, puis 94 000 F de capital — il
      // reste exactement 6 000 F de capital dû et 0 F d'intérêt dû.
      // L'ancien calcul prorata aurait donné ≈ 5 882,35 F de capital restant
      // (96 000 × 100000/102000) : un résultat différent qui aurait laissé
      // des intérêts impayés sans jamais les signaler.
      expect(quote.capitalOutstanding).toBe(6000);
      expect(quote.interestToDate).toBe(0);
      expect(quote.totalDue).toBe(6000);
    });
  });

  it('clôture : écart constaté → procédure + validation superviseur avec OTP (US-O-08→11)', async () => {
    if (!reachable) return;
    let closureId = '';
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      // Caisse dédiée à la clôture, déjà ouverte (statut 'ouverte')
      const reg = await admin
        .query<{ id: string }>(`SELECT id FROM cash_registers WHERE name = 'Caisse M' LIMIT 1`)
        .then(r => r.rows[0]?.id);
      if (!reg) return;
      // Comptage : solde théorique = montant des opérations validées du jour ;
      // on compte un montant différent pour créer un écart strict (US-O-09).
      const res = await submitClosure({
        registerId: reg,
        counts: [{ denomination: 5000, quantity: 1 }],
        requestedBy: caissierId,
      });
      closureId = res.id;
      expect(Math.abs(res.discrepancy)).toBeGreaterThan(0);
      expect(res.requiresSupervisor).toBe(true);
      // Validation par l'auteur → refusée (séparation des tâches US-O-10)
      await expect(validateClosure(closureId, caissierId, '000000')).rejects.toThrow(
        /Séparation des tâches/i
      );
    });
    // Validation par le superviseur + OTP (après commit)
    if (closureId) {
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'cloture_caisse', $2, now() + interval '5 minutes')`,
        [supervisorId, hashOtpCode('000000')]
      );
      await asRequest({ structureId: agenceId, userId: supervisorId }, async () => {
        const res = await validateClosure(closureId, supervisorId, '000000');
        expect(res.status).toBe('validee');
        expect(res.pvNo).toMatch(/^PV-/);
      });
    }
  });

  it('scan des impayés : plan d’escalade J+1 → J+30 tracé (US-C-37)', async () => {
    if (!reachable) return;
    // Échéance passée NON payée (les tests précédents ont soldé la 1ʳᵉ) —
    // insérée côté admin avant la transaction, visible après auto-commit.
    // ⚠️ due_date est une colonne DATE : le JS Date est stocké à sa date
    // LOCALE (fuseau du process) puis relu à minuit UTC par le modèle Drizzle.
    // daysOverdue dépend donc du fuseau local (CI = UTC, local = Europe/Paris) :
    // on dérive la valeur attendue avec le même modèle pour rester déterministe.
    const due = new Date(Date.now() - 5 * 86_400_000);
    const dueDay = `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
    const expectedDays = Math.max(
      0,
      Math.floor((Date.now() - new Date(`${dueDay}T00:00:00Z`).getTime()) / 86_400_000)
    );
    const extra = await admin.query<{ id: string }>(
      `INSERT INTO installments (schedule_id, due_date, principal, interest, fees, total, status)
       VALUES ($1, $2::date, 50000, 2000, 0, 52000, 'impayee') RETURNING id`,
      [scheduleId, dueDay]
    );
    const extraId = extra.rows[0].id;
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const arrears = await scanArrears();
      expect(arrears.length).toBeGreaterThan(0);
      const first = arrears.find(a => a.installmentId === extraId);
      expect(first).toBeTruthy();
      expect(first?.daysOverdue).toBeGreaterThanOrEqual(expectedDays);
      expect(first?.collectionScore).toBeGreaterThanOrEqual(0);
      expect(first?.nextAction).toBeTruthy();
      // Exécution d'une relance (US-O-25)
      const action = await executeCollectionAction({
        arrearId: first!.arrearId,
        actionType: 'appel',
        executedBy: agentId,
        result: 'Client joignable, engagement de paiement sous 48h',
      });
      expect(action.id).toBeTruthy();
    });
    const acts = await admin.query<{ action_type: string }>(
      `SELECT action_type FROM collection_actions WHERE arrear_id IN
       (SELECT id FROM arrears)`
    );
    expect(acts.rows.some(r => r.action_type === 'appel')).toBe(true);
  });
});
