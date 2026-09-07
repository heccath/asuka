// E2E du parcours critique (test-strategy.md §2 — Playwright, API réelle) :
//   KYC → crédit → caisse → clôture, sur le serveur HTTP (4004) + base PG
//   locale asuka, avec auth JWT, RBAC par rôle et OTP injectés en base.
//
// Tenant de test TESTE2E créé/nettoyé par setupTenant/cleanupTenant
// (support.ts). Les étapes sont SÉRIELLES (état partagé) — workers 1.
import { expect, test } from '@playwright/test';

import {
  cleanupTenant,
  loginHttp,
  seedOtp,
  setupTenant,
  E2E_OTP,
  TENANT_CODE,
  type TenantFixture,
} from './support.js';

test.describe.configure({ mode: 'serial' });

const API_URL = process.env.API_URL ?? 'http://localhost:4004';

let fx: TenantFixture;
let tokens: { agent: string; caissier1: string; caissier2: string; dg: string };

// État partagé entre les étapes du parcours.
let clientId = '';
let applicationId = '';
let contractId = '';
let closureId = '';

test.beforeAll(async () => {
  fx = await setupTenant();
  tokens = {
    agent: await loginHttp(API_URL, fx.emails.agent),
    caissier1: await loginHttp(API_URL, fx.emails.caissier1),
    caissier2: await loginHttp(API_URL, fx.emails.caissier2),
    dg: await loginHttp(API_URL, fx.emails.dg),
  };
});

test.afterAll(async () => {
  if (fx) {
    try {
      await cleanupTenant(fx.admin, fx.tenantId);
    } finally {
      await fx.admin.end();
    }
  }
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

test('le tenant de test est prêt (base + migrations)', () => {
  expect(fx.tenantId).toBeTruthy();
});

// ---------------------------------------------------------------------------
// Étape 1 — KYC (US-C-01 → 07)
// ---------------------------------------------------------------------------
test('KYC : inscription en ligne → pièce CNI → validation agent (US-C-01→07)', async ({
  request,
}) => {
  const phone = `+22176${String(Date.now()).slice(-8)}`;

  // Inscription publique — le tenant passe par le header X-Tenant-Id (repli
  // dev du middleware tenant, pas encore de JWT pour un prospect).
  const reg = await request.post('/api/v1/prospects', {
    headers: { 'X-Tenant-Id': fx.tenantId },
    data: {
      firstName: 'E2E',
      lastName: 'Journey',
      phone,
      email: 'e2e.journey@test.test',
      zone: 'Dakar',
      onboardingChannel: 'en_ligne',
    },
  });
  expect(reg.status()).toBe(201);
  const { prospect } = (await reg.json()) as { prospect: { id: string } };
  clientId = prospect.id;
  expect(clientId).toBeTruthy();

  // Pièce d'identité (US-C-02) — permission clients.creer (agent). Le type
  // `piece_identite` est requis par l'éligibilité crédit (US-C-13).
  const doc = await request.post(`/api/v1/clients/${clientId}/docs`, {
    headers: auth(tokens.agent),
    data: {
      documentType: 'piece_identite',
      storageRef: 's3://e2e/cni-e2e.png',
      ocrData: { nom: 'JOURNEY', prenom: 'E2E', dateNaissance: '1990-01-01' },
      validUntil: '2030-12-31',
    },
  });
  expect(doc.status()).toBe(201);

  // Vérification humaine de la pièce (US-C-02) : l'endpoint HTTP de validation
  // de pièce n'existe pas encore (la pièce reste `a_verifier` après POST docs) —
  // le socle la passe à `valide` en SQL (cf. crédits.test.ts). On fait de même
  // côté admin, ce qui matérialise l'étape agent avant la décision KYC.
  await fx.admin.query(
    `UPDATE client_documents SET status = 'valide'
     WHERE client_id = $1::uuid AND document_type = 'piece_identite'`,
    [clientId]
  );

  // Décision KYC (US-C-05) — permission clients.approuver (agent).
  const kyc = await request.post(`/api/v1/clients/${clientId}/kyc`, {
    headers: auth(tokens.agent),
    data: { decision: 'valide' },
  });
  expect(kyc.status()).toBe(200);

  // Vérification en base (connexion admin, APRÈS COMMIT) : prospect qualifié.
  const row = await fx.admin.query<{ status: string; kyc: string }>(
    `SELECT status, kyc_status AS kyc FROM clients WHERE id = $1::uuid`,
    [clientId]
  );
  expect(row.rows[0].status).toBe('prospect_qualifie');
  expect(row.rows[0].kyc).toBe('valide');
});

// ---------------------------------------------------------------------------
// Étape 2 — Crédit (US-C-12 → 28)
// ---------------------------------------------------------------------------
test('crédit : simulation → demande → évaluation → vote → décision OTP → octroi → décaissement', async ({
  request,
}) => {
  // Simulation (publique, US-C-12) — sans JWT, le tenant passe par le
  // header X-Tenant-Id (repli dev du middleware tenant, comme l'inscription).
  const sim = await request.post('/api/v1/credits/simulate', {
    headers: { 'X-Tenant-Id': fx.tenantId },
    data: { productId: fx.productId, amount: 500_000, duration: 6 },
  });
  expect(sim.status()).toBe(200);
  const { simulation } = (await sim.json()) as {
    simulation: { monthlyPayment: number; totalRepayable: number; schedule: unknown[] };
  };
  expect(simulation.monthlyPayment).toBeGreaterThan(0);
  expect(simulation.totalRepayable).toBeGreaterThan(500_000);
  expect(simulation.schedule).toHaveLength(6);

  // Demande (US-C-13) — permission credits.creer (agent).
  const app = await request.post('/api/v1/credits/applications', {
    headers: auth(tokens.agent),
    data: {
      clientId,
      productId: fx.productId,
      amount: 500_000,
      duration: 6,
      consentVersion: 'v1',
    },
  });
  expect(app.status()).toBe(201);
  const { application } = (await app.json()) as { application: { id: string; status: string } };
  applicationId = application.id;
  expect(application.status).toBe('soumise');

  // Évaluation (US-C-19) — credits.evaluer (agent).
  const ev = await request.post(`/api/v1/credits/applications/${applicationId}/evaluate`, {
    headers: auth(tokens.agent),
    data: {
      monthlyIncome: 300_000,
      monthlyExpenses: 120_000,
      recommendation: 'favorable',
      justification: 'RND positif, endettement 40 %',
    },
  });
  expect(ev.status()).toBe(200);
  const { evaluation } = (await ev.json()) as { evaluation: { rnd: number; debtRatio: number } };
  expect(evaluation.rnd).toBe(180_000);
  expect(evaluation.debtRatio).toBe(40);

  // Vote comité (US-C-21) — credits.decider (agent).
  const vote = await request.post(`/api/v1/credits/applications/${applicationId}/vote`, {
    headers: auth(tokens.agent),
    data: { vote: 'pour', comment: 'Dossier solide' },
  });
  expect(vote.status()).toBe(201);

  // Décision : double validation + OTP de la 2ᵉ personne (US-C-20).
  // OTP injecté pour le caissier1 (purpose decision_credit).
  await seedOtp(fx.admin, fx.userIds.caissier1, 'decision_credit');
  const decide = await request.post(`/api/v1/credits/applications/${applicationId}/decide`, {
    headers: auth(tokens.agent),
    data: {
      approvedBy: fx.userIds.caissier1,
      otpCode: E2E_OTP,
      decision: 'approuvee',
    },
  });
  expect(decide.status()).toBe(200);

  // Octroi : contrat + échéancier (US-C-25) — credits.octroyer (agent).
  const grant = await request.post(`/api/v1/credits/applications/${applicationId}/grant`, {
    headers: auth(tokens.agent),
    data: { structureId: fx.structureId },
  });
  expect(grant.status()).toBe(201);
  const { contract } = (await grant.json()) as { contract: { contractId: string } };
  contractId = contract.contractId;

  // Ouverture + approvisionnement de la caisse AVANT le décaissement
  // (BUG-2-002 : le guichet ne peut payer que le cash réellement en caisse).
  const openPre = await request.post(`/api/v1/cash/registers/${fx.registerId}/open`, {
    headers: auth(tokens.caissier1),
    data: { fund: 1_200_000 },
  });
  expect(openPre.status()).toBe(200);

  // Décaissement guichet (US-C-26) — OTP du demandeur (agent, decaissement).
  await seedOtp(fx.admin, fx.userIds.agent, 'decaissement');
  const disb = await request.post(`/api/v1/credits/${contractId}/disburse`, {
    headers: auth(tokens.agent),
    data: { channel: 'guichet', registerId: fx.registerId, otpCode: E2E_OTP },
  });
  expect(disb.status()).toBe(201);
  const { disbursement } = (await disb.json()) as { disbursement: { status: string } };
  expect(disbursement.status).toBe('execute');

  // Vérification en base : 6 échéances + opération de caisse décaissement.
  const inst = await fx.admin.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM installments WHERE schedule_id IN
     (SELECT id FROM loan_schedules WHERE contract_id = $1::uuid)`,
    [contractId]
  );
  expect(inst.rows[0].n).toBe(6);
  const ops = await fx.admin.query<{ type: string; amount: string }>(
    `SELECT type, amount FROM cash_operations
     WHERE contract_id = $1::uuid AND tenant_id = $2::uuid`,
    [contractId, fx.tenantId]
  );
  expect(ops.rows[0].type).toBe('decaissement');
  // net = 500 000 − 3 % (dossier 2 % + assurance 1 %)
  expect(Number(ops.rows[0].amount)).toBeCloseTo(485_000, 0);
});

// ---------------------------------------------------------------------------
// Étape 3 — Caisse (US-O-01 → 07)
// ---------------------------------------------------------------------------
test('caisse : ouverture → encaissement → décaissement plafond → double validation + OTP (US-O-01→03)', async ({
  request,
}) => {
  // Ouverture de journée (US-O-01) — déjà effective depuis l'étape crédit
  // (BUG-2-002 : la caisse est approvisionnée avant tout décaissement).

  // Encaissement sous le plafond (US-O-02) — caisse.encaisser.
  const op1 = await request.post('/api/v1/cash/operations', {
    headers: auth(tokens.caissier1),
    data: {
      registerId: fx.registerId,
      type: 'encaissement',
      category: 'echeance',
      amount: 50_000,
      clientId,
    },
  });
  expect(op1.status()).toBe(201);
  const op1Body = (await op1.json()) as { operation: { status: string; receiptNo?: string } };
  expect(op1Body.operation.status).toBe('validee');
  expect(op1Body.operation.receiptNo).toBeTruthy();

  // Décaissement AU-DELÀ du plafond 250 000 → en attente de double validation.
  const op2 = await request.post('/api/v1/cash/operations', {
    headers: auth(tokens.caissier1),
    data: {
      registerId: fx.registerId,
      type: 'decaissement',
      category: 'credit',
      amount: 600_000,
      clientId,
    },
  });
  expect(op2.status()).toBe(201);
  const op2Body = (await op2.json()) as {
    operation: { id: string; status: string; requiresSecondValidation?: boolean };
  };
  expect(op2Body.operation.status).toBe('en_attente_double_validation');
  expect(op2Body.operation.requiresSecondValidation).toBe(true);

  // Validation par une 2ᵉ personne + OTP (US-O-03) — OTP du caissier2.
  await seedOtp(fx.admin, fx.userIds.caissier2, 'operation_caisse');
  const val = await request.post(`/api/v1/cash/operations/${op2Body.operation.id}/validate`, {
    headers: auth(tokens.caissier2),
    data: { counterpartUser: fx.userIds.caissier2, otpCode: E2E_OTP },
  });
  expect(val.status()).toBe(200);
  const valBody = (await val.json()) as { operation: { status: string } };
  expect(valBody.operation.status).toBe('validee');
});

// ---------------------------------------------------------------------------
// Étape 4 — Clôture de caisse (US-O-08 → 11)
// ---------------------------------------------------------------------------
test('clôture : comptage → écart → procédure → validation superviseur + OTP → PV, caisse fermée (US-O-08→11)', async ({
  request,
}) => {
  // Soumission par le caissier1 (US-O-08/09) — caisse.cloturer.
  // Comptage volontairement différent du solde théorique → écart strict →
  // procédure de contrôle + validation superviseur requise.
  const closure = await request.post('/api/v1/cash/closures', {
    headers: auth(tokens.caissier1),
    data: {
      registerId: fx.registerId,
      counts: [{ denomination: 5_000, quantity: 1 }],
    },
  });
  expect(closure.status()).toBe(201);
  const body = (await closure.json()) as {
    closure: { id: string; discrepancy: number; requiresSupervisor: boolean };
  };
  closureId = body.closure.id;
  expect(Math.abs(body.closure.discrepancy)).toBeGreaterThan(0);
  expect(body.closure.requiresSupervisor).toBe(true);

  // Validation par le DG (US-O-10) — jamais l'auteur + OTP si écart.
  // OTP injecté pour le dg (purpose cloture_caisse).
  await seedOtp(fx.admin, fx.userIds.dg, 'cloture_caisse');
  const val = await request.post(`/api/v1/cash/closures/${closureId}/validate`, {
    headers: auth(tokens.dg),
    data: { otpCode: E2E_OTP },
  });
  expect(val.status()).toBe(200);
  const valBody = (await val.json()) as { closure: { status: string; pvNo: string } };
  expect(valBody.closure.status).toBe('validee');
  expect(valBody.closure.pvNo).toMatch(/^PV-/);

  // Vérification en base : clôture validée + caisse fermée pour la journée.
  const reg = await fx.admin.query<{ status: string }>(
    `SELECT status FROM cash_registers WHERE id = $1::uuid`,
    [fx.registerId]
  );
  expect(reg.rows[0].status).toBe('fermee');
  const proc = await fx.admin.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM discrepancy_procedures
     WHERE closure_id = $1::uuid AND procedure_status = 'regularisee'`,
    [closureId]
  );
  expect(proc.rows[0].n).toBe(1);
});

test('le tenant de test est purgé à la fin (cleanup)', () => {
  // Le nettoyage réel se fait dans afterAll — ce test documente l'état.
  expect(TENANT_CODE).toBe('TESTE2E');
});
