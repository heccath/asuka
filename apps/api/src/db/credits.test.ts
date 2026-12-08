// Tests d'intégration Crédits & Caisse (SP5–6 — migration 0009, US-C-12 → 28,
// US-O-01 → 07). S'exécutent sur la base locale asuka.
// Scénario : tenant TESTL, agence, agent crédit, caissier, produit de crédit
// avec paramètres (taux 24 %, échéances mensuelles, amortissement constant).
// Vérifie :
//  1. simulateCredit : échéancier conforme aux paramètres (US-C-12) ;
//  2. submitApplication : KYC requis + pièce à jour (US-C-13) ;
//  3. evaluateApplication : RND, capacité, recommandation indicative (US-C-19) ;
//  4. voteInCommittee + decideApplication : double validation + OTP (US-C-20/21) ;
//  5. createContractAndSchedule : contrat + échéancier générés (US-C-25) ;
//  6. disburseCredit guichet : opération de caisse + reçu (US-C-26) ;
//  7. caisse : ouverture, encaissement, plafond → double validation (US-O-01→03).
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';
import { openRegister, recordCashOperation, validatePendingOperation } from '../cash/service.js';
import {
  createContractAndSchedule,
  decideApplication,
  disburseCredit,
  evaluateApplication,
  listContracts,
  simulateCredit,
  submitApplication,
  voteInCommittee,
} from '../credits/service.js';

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
let productId: string;
let registerId: string;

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
  // Le plan comptable est seedé (0006) — `seedChart` n'est plus nécessaire.
  await admin.query(`SELECT set_config('app.audit_maintenance', 'on', false)`);
  await operatorId(admin);
  await resetBusinessData(admin);
  await admin.query(
    `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE code = 'TESTL-CREDIT')`
  );
  await admin.query(
    `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE code = 'TESTL-CREDIT')`
  );
  await admin.query(`DELETE FROM products WHERE code = 'TESTL-CREDIT'`);

  agenceId = await createStructureRow(admin, 'Agence L', 'agence', undefined, 'Dakar');
  agentId = await createUser(admin, 'agentl@test.test', 'hash', agenceId);
  caissierId = await createUser(admin, 'caisse@test.test', 'hash', agenceId);

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('TESTL-CREDIT', 'Credit Test', 'credit_individuel', 'actif') RETURNING id`
  );
  productId = p.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'montant_min', '{"v":100000}'),
     ($1, 'montant_max', '{"v":2000000}'),
     ($1, 'duree_min', '{"v":1}'),
     ($1, 'duree_max', '{"v":12}'),
     ($1, 'taux', '{"mode":"degressif","valeur":24}'),
     ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}')`,
    [productId]
  );
  await admin.query(
    `INSERT INTO product_fees (product_id, fee_type, mode, value, imputation) VALUES
     ($1, 'dossier', 'pourcentage', 2, 'client'),
     ($1, 'assurance', 'pourcentage', 1, 'client')`,
    [productId]
  );
  const r = await admin.query<{ id: string }>(
    `INSERT INTO cash_registers (structure_id, type, name, op_cap)
     VALUES ($1, 'agence', 'Caisse L', 500000) RETURNING id`,
    [agenceId]
  );
  registerId = r.rows[0].id;
  // Plan comptable minimal (SP10-T1) : le postage automatique résout les
  // comptes par code SYSCOHADA — provisionné en prod par le seed 0006.
  // Plan comptable : seed 0006, aucun appel nécessaire.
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

/** Supprime toutes les données du tenant de test (ordre FK descendant). */

describe('Crédits & Caisse (SP5–6)', () => {
  it('la base de test est disponible', () => {
    expect(reachable).toBe(true);
  });

  it('simulation conforme aux paramètres produit (US-C-12)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const sim = await simulateCredit({ productId, amount: 1_000_000, duration: 12 });
      expect(sim.monthlyPayment).toBeGreaterThan(0);
      expect(sim.totalRepayable).toBeGreaterThan(1_000_000);
      expect(sim.totalFees).toBeGreaterThan(0); // dossier 2 % + assurance 1 %
      expect(sim.schedule).toHaveLength(12);
      expect(sim.schedule[0].principal).toBeCloseTo(1_000_000 / 12, 0);
      expect(sim.indicative).toBe(true); // décision humaine (US-C-19)
      expect(sim.totalInterest).toBeGreaterThan(0);
      // Phase 7 (RG-Q4-SIM) : TAEG exposé (même calcul actuariel annualisé que
      // le TEG — computeTeg() annualise déjà par composition).
      expect(sim.taeg).toBe(sim.teg);
      expect(sim.taeg).toBeGreaterThan(0);
    });
  });

  it('demande bloquée sans KYC validé (US-C-13)', async () => {
    if (!reachable) return;
    // Insertion admin AVANT la transaction (visible après auto-commit).
    const client = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
         VALUES ($1, 'Jean', 'SansKYC', '771234500', 'a_valider', 'prospect') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await expect(
        submitApplication({
          clientId: client,
          productId,
          amount: 500_000,
          duration: 6,
          consentVersion: 'v1',
        })
      ).rejects.toThrow(/KYC|Pièce/i);
    });
  });

  it('demande refusée pour un client gelé LCB-FT (phase 7, fin-B4)', async () => {
    if (!reachable) return;
    const client = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, aml_status, status)
         VALUES ($1, 'Gel', 'Demande', '771234503', 'valide', 'gel', 'client') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
       VALUES ($1, 'piece_identite', 'valide', 's3://test/gel-demande.png', now() + interval '1 year')`,
      [client]
    );
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      await expect(
        submitApplication({
          clientId: client,
          productId,
          amount: 500_000,
          duration: 6,
          consentVersion: 'v1',
        })
      ).rejects.toThrow(/gelés/);
    });
  });

  it('refuse une seconde demande active sur le même produit (doublon, phase 7 fin-B4)', async () => {
    if (!reachable) return;
    const client = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
         VALUES ($1, 'Doublon', 'Demande', '771234504', 'valide', 'client') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
       VALUES ($1, 'piece_identite', 'valide', 's3://test/doublon-demande.png', now() + interval '1 year')`,
      [client]
    );
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const first = await submitApplication({
        clientId: client,
        productId,
        amount: 500_000,
        duration: 6,
        consentVersion: 'v1',
      });
      expect(first.status).toBe('soumise');
      await expect(
        submitApplication({
          clientId: client,
          productId,
          amount: 300_000,
          duration: 6,
          consentVersion: 'v1',
        })
      ).rejects.toThrow(/doublon/);
    });
  });

  it('parcours complet : demande → évaluation → vote → décision → octroi → décaissement', async () => {
    if (!reachable) return;
    let clientId = '';
    let applicationId = '';
    let contractId = '';
    // Client éligible (KYC validé + pièce valide) — inséré AVANT la transaction.
    clientId = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
         VALUES ($1, 'Awa', 'Diop', '771234501', 'valide', 'client') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    const doc = await admin
      .query<{ id: string }>(
        `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
         VALUES ($1, 'piece_identite', 'valide', 's3://test/awa.png', now() + interval '1 year') RETURNING id`,
        [clientId]
      )
      .then(r => r.rows[0].id);
    expect(doc).toBeTruthy();

    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      // 1. Demande (US-C-13)
      const app = await submitApplication({
        clientId,
        productId,
        amount: 500_000,
        duration: 6,
        consentVersion: 'v1',
      });
      applicationId = app.id;
      expect(app.status).toBe('soumise');

      // 2. Évaluation (US-C-19)
      const evalRes = await evaluateApplication({
        applicationId,
        monthlyIncome: 300_000,
        monthlyExpenses: 120_000,
        fiveC: { character: 'ok', capacity: 180_000 },
        recommendation: 'favorable',
        justification: 'RND positif, endettement 40 %',
      });
      expect(evalRes.rnd).toBe(180_000);
      expect(evalRes.debtRatio).toBe(40);
      expect(evalRes.capacity).toBe(90_000);
      expect(evalRes.indicative).toBe(true);

      // 3. Vote comité (US-C-21)
      const vote = await voteInCommittee(applicationId, agentId, 'pour', 'Dossier solide');
      expect(vote.id).toBeTruthy();
      // BUG-2-004 (campagne 2) — vote en double : 409 explicite (plus de 201 {id:""}).
      await expect(voteInCommittee(applicationId, agentId, 'pour', 'Second vote')).rejects.toThrow(
        /déjà voté/
      );

      // 4. Décision : double validation + OTP de la 2ᵉ personne (US-C-20)
      //    On simule l'OTP émis pour `caissierId` (purpose decision_credit).
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'decision_credit', $2, now() + interval '5 minutes')`,
        [caissierId, hashOtpCode('000000')]
      );
      await expect(
        decideApplication({
          applicationId,
          decidedBy: agentId,
          approvedBy: agentId,
          otpCode: '000000',
          decision: 'approuvee',
        })
      ).rejects.toThrow(/deux personnes distinctes/i);
      const decided = await decideApplication({
        applicationId,
        decidedBy: agentId,
        approvedBy: caissierId,
        otpCode: '000000',
        decision: 'approuvee',
      });
      expect(decided.status).toBe('approuvee');
    });

    // 5. Octroi : contrat + échéancier (US-C-25)
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const res = await createContractAndSchedule({
        applicationId,
        structureId: agenceId,
        contractNo: `TESTL-0001`,
        generatedBy: agentId,
      });
      contractId = res.contractId;
      expect(res.scheduleId).toBeTruthy();
    });
    // Vérification admin APRÈS le COMMIT (connexion séparée : ne voit que les
    // lignes commitées — même règle qu'au sprint 3-4).
    const inst = await admin.query<{ total: string }>(
      `SELECT total FROM installments WHERE schedule_id IN
       (SELECT id FROM loan_schedules WHERE contract_id = $1::uuid) ORDER BY due_date`,
      [contractId]
    );
    expect(inst.rows).toHaveLength(6);

    // 6. Décaissement guichet (US-C-26) — OTP décaissement
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'decaissement', $2, now() + interval '5 minutes')`,
        [caissierId, hashOtpCode('000000')]
      );
      // BUG-2-002 (campagne 2) — caisse sans fond : le guichet ne peut pas
      // décaisser plus que le cash disponible (solde 0 → 409 insufficient_funds).
      await expect(
        disburseCredit({
          contractId,
          channel: 'guichet',
          registerId,
          otpCode: '000000',
          requestedBy: caissierId,
        })
      ).rejects.toThrow(/insuffisant/);
      // Approvisionnement de la caisse (retrait banque validé) puis retry.
      await admin.query(
        `INSERT INTO cash_operations
           (register_id, type, category, amount, status, created_by)
         VALUES ($1::uuid, 'retrait_banque', 'autre', 600000, 'validee', $2::uuid)`,
        [registerId, caissierId]
      );
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'decaissement', $2, now() + interval '5 minutes')`,
        [caissierId, hashOtpCode('000000')]
      );
      const disb = await disburseCredit({
        contractId,
        channel: 'guichet',
        registerId,
        otpCode: '000000',
        requestedBy: caissierId,
      });
      expect(disb.status).toBe('execute');
    });
    // Vérification admin APRÈS le COMMIT (opération de caisse générée).
    const ops = await admin.query<{ type: string; amount: string }>(
      `SELECT type, amount FROM cash_operations
       WHERE contract_id = $1::uuid`,
      [contractId]
    );
    expect(ops.rows.length).toBeGreaterThan(0);
    expect(ops.rows[0].type).toBe('decaissement');
    // net = 500 000 − 3 % (dossier 2 % + assurance 1 %)
    expect(Number(ops.rows[0].amount)).toBeCloseTo(485_000, 0);

    // Phase 10 (ANA-P3-13) : prime d'assurance au décaissement — calcul
    // (1 % de 500 000) ET écriture comptable réellement posées, pas
    // seulement déduites du net décaissé.
    const disbursement = await admin.query<{ insurance_premium: string }>(
      `SELECT insurance_premium FROM disbursements WHERE contract_id = $1`,
      [contractId]
    );
    expect(Number(disbursement.rows[0].insurance_premium)).toBeCloseTo(5_000, 0);
    const insuranceLine = await admin.query<{ credit: string }>(
      `SELECT jl.credit FROM journal_lines jl
       JOIN chart_accounts ca ON ca.id = jl.account_id
       JOIN journal_entries je ON je.id = jl.entry_id
       WHERE je.source_type = 'disbursement' AND ca.code = '471000'
         AND je.source_id = (SELECT id FROM disbursements WHERE contract_id = $1)`,
      [contractId]
    );
    expect(insuranceLine.rows.length).toBeGreaterThan(0);
    expect(Number(insuranceLine.rows[0].credit)).toBeCloseTo(5_000, 0);
  });

  it('décaissement refusé si le client est gelé LCB-FT après octroi (phase 6)', async () => {
    if (!reachable) return;
    const clientId = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
         VALUES ($1, 'Moussa', 'Gel', '771234509', 'valide', 'client') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
       VALUES ($1, 'piece_identite', 'valide', 's3://test/moussa.png', now() + interval '1 year')`,
      [clientId]
    );

    let applicationId = '';
    let contractId = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const app = await submitApplication({
        clientId,
        productId,
        amount: 300_000,
        duration: 6,
        consentVersion: 'v1',
      });
      applicationId = app.id;
      await evaluateApplication({
        applicationId,
        monthlyIncome: 300_000,
        monthlyExpenses: 120_000,
        fiveC: { character: 'ok', capacity: 180_000 },
        recommendation: 'favorable',
        justification: 'RND positif',
      });
      await voteInCommittee(applicationId, agentId, 'pour', 'OK');
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'decision_credit', $2, now() + interval '5 minutes')`,
        [caissierId, hashOtpCode('000000')]
      );
      await decideApplication({
        applicationId,
        decidedBy: agentId,
        approvedBy: caissierId,
        otpCode: '000000',
        decision: 'approuvee',
      });
    });
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const res = await createContractAndSchedule({
        applicationId,
        structureId: agenceId,
        contractNo: `TESTL-GEL-0001`,
        generatedBy: agentId,
      });
      contractId = res.contractId;
    });
    // Le client est gelé APRÈS l'octroi — le décaissement doit être bloqué.
    await admin.query(`UPDATE clients SET aml_status = 'gel' WHERE id = $1`, [clientId]);
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'decaissement', $2, now() + interval '5 minutes')`,
        [caissierId, hashOtpCode('000000')]
      );
      await expect(
        disburseCredit({
          contractId,
          channel: 'guichet',
          registerId,
          otpCode: '000000',
          requestedBy: caissierId,
        })
      ).rejects.toThrow(/gelés/);
    });
    // Nettoyage : ce contrat jamais décaissé ne doit pas fausser le compte de
    // contrats actifs attendu par le test listContracts plus bas.
    await admin.query(`UPDATE contracts SET status = 'cloture' WHERE id = $1`, [contractId]);
  });

  it("fin-D1b : l'évaluateur du dossier ne peut pas être aussi l'approbateur indépendant", async () => {
    if (!reachable) return;
    const clientId = await admin
      .query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
           VALUES ($1, 'Fatou', 'Ndiaye', '771234502', 'valide', 'client') RETURNING id`,
        [agenceId]
      )
      .then(r => r.rows[0].id);
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
         VALUES ($1, 'piece_identite', 'valide', 's3://test/fatou.png', now() + interval '1 year')`,
      [clientId]
    );

    let applicationId = '';
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      const app = await submitApplication({
        clientId,
        productId,
        amount: 300_000,
        duration: 6,
        consentVersion: 'v1',
      });
      applicationId = app.id;
      // Évalué par agentId — app_current_user() de cette transaction.
      await evaluateApplication({
        applicationId,
        monthlyIncome: 300_000,
        monthlyExpenses: 120_000,
        fiveC: { character: 'ok', capacity: 180_000 },
        recommendation: 'favorable',
        justification: 'Dossier solide',
      });
    });

    await admin.query(
      `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'decision_credit', $2, now() + interval '5 minutes')`,
      [agentId, hashOtpCode('111111')]
    );
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      // decidedBy (caissierId) ≠ approvedBy (agentId) : la garde US-C-20
      // (deux personnes distinctes) est respectée — mais agentId est
      // justement l'évaluateur du dossier : fin-D1b doit refuser.
      await expect(
        decideApplication({
          applicationId,
          decidedBy: caissierId,
          approvedBy: agentId,
          otpCode: '111111',
          decision: 'approuvee',
        })
      ).rejects.toThrow(/fin-D1b|évaluateur/);
    });
  });

  it('listContracts : liste + agrégats portefeuille (SC-BO-10/13)', async () => {
    if (!reachable) return;
    let res: Awaited<ReturnType<typeof listContracts>>;
    await asRequest({ structureId: agenceId, userId: agentId }, async () => {
      res = await listContracts();
    });
    const found = res!.contracts.find(c => c.contractNo === 'TESTL-0001');
    expect(found).toBeTruthy();
    expect(found!.amount).toBeGreaterThan(0);
    expect(found!.remaining).toBe(6);
    expect(found!.nextDueDate).toBeTruthy();
    expect(found!.nextAmount).toBeGreaterThan(0);
    expect(res!.summary.active).toBe(1);
    expect(res!.summary.outstanding).toBeCloseTo(found!.amount, 0);
    expect(res!.summary.avgRate).toBeGreaterThan(0);
    expect(res!.summary.late).toBe(0);
  });

  it('caisse : ouverture + encaissement + plafond → double validation (US-O-01→03)', async () => {
    if (!reachable) return;
    await asRequest({ structureId: agenceId, userId: caissierId }, async () => {
      const open = await openRegister(registerId, caissierId, 100_000);
      expect(open.status).toBe('ouverte');

      // Encaissement normal (sous le plafond 500 000)
      const ok = await recordCashOperation({
        registerId,
        type: 'encaissement',
        category: 'echeance',
        amount: 50_000,
        requestedBy: caissierId,
      });
      expect(ok.status).toBe('validee');
      expect(ok.receiptNo).toBeTruthy();

      // Décaissement au-delà du plafond → en attente de double validation
      const pending = await recordCashOperation({
        registerId,
        type: 'decaissement',
        category: 'credit',
        amount: 600_000,
        requestedBy: caissierId,
      });
      expect(pending.status).toBe('en_attente_double_validation');
      expect(pending.requiresSecondValidation).toBe(true);

      // Validation de l'opération en attente : 2ᵉ personne + OTP (US-O-03)
      await admin.query(
        `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
         VALUES ($1::uuid, 'operation_caisse', $2, now() + interval '5 minutes')`,
        [agentId, hashOtpCode('000000')]
      );
      const validated = await validatePendingOperation({
        operationId: pending.id,
        counterpartUser: agentId,
        otpCode: '000000',
      });
      expect(validated.status).toBe('validee');
      expect(validated.receiptNo).toBeTruthy();
    });
  });
});
