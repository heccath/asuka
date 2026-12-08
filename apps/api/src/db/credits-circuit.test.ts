/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
// Tests d'intégration — circuit de crédit complet à l'écran (D1, migrations 0075/0076).
// Les routes sont appelées via le contrôleur (gate de permission + service) dans une
// transaction RLS réelle. Vérifie :
//  1. brouillon → modification → soumission (éligibilité KYC au moment de soumettre) ;
//  2. cycle complet : évaluation → garantie → vote → décision (OTP) → octroi → décaissement,
//     avec historique daté, détail de demande, détail de contrat et amortissement complet ;
//  3. annulation motivée et réponse aux compléments ;
//  4. crédit de groupe (groupe actif, demandeur membre) ;
//  5. refus d'un utilisateur sans permission et plafond de délégation ;
//  6. remboursements : anticipé, moratoire, rééchelonnement, solde du contrat.
import type { Request } from 'express';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hashOtpCode } from '../auth/otp.js';
import { CreditsController } from '../credits/credits.controller.js';
import { RepaymentsController } from '../repayments/repayments.controller.js';
import { quoteEarlyRepayment, requestRescheduling } from '../repayments/service.js';

import { requestContext } from './context.js';
import {
  assignRole,
  createStructureRow,
  createTestRole,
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
let agentId: string; // credits.* complet
let approverId: string; // seconde personne (OTP)
let plainId: string; // aucune permission
let limitedId: string; // délégation credits.decider plafonnée
let productId: string;
let groupProductId: string;
let clientId: string;
let noKycClientId: string;

const credits = new CreditsController();
const repayments = new RepaymentsController();

function req(userId: string): Request {
  return { auth: { sub: userId } } as unknown as Request;
}

type Json = Record<string, any>;

async function as<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const client = await appPool.connect();
  await client.query('BEGIN');
  await client.query('SELECT app_set_current_structure($1)', [agenceId]);
  await client.query('SELECT app_set_current_user($1)', [userId]);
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

async function otp(userId: string, purpose: string): Promise<void> {
  await admin.query(
    `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
     VALUES ($1::uuid, $2, $3, now() + interval '5 minutes')`,
    [userId, purpose, hashOtpCode('000000')]
  );
}

async function newDraft(amount = 500_000, duration = 6, cid = clientId): Promise<string> {
  const r = (await as(agentId, () =>
    credits.submit(req(agentId), {
      clientId: cid,
      productId,
      amount,
      duration,
      draft: true,
    })
  )) as Json;
  return r.application.id as string;
}

async function detail(id: string, userId = agentId): Promise<Json> {
  return (await as(userId, () => credits.getApplication(req(userId), id))) as Json;
}

async function submitIt(id: string): Promise<void> {
  await as(agentId, () => credits.submitDraftRoute(req(agentId), id, {}));
}

async function decide(
  id: string,
  decision: 'approuvee' | 'refusee' | 'complements',
  by = agentId
): Promise<Json> {
  await otp(approverId, 'decision_credit');
  return (await as(by, () =>
    credits.decide(req(by), id, {
      approvedBy: approverId,
      otpCode: '000000',
      decision,
      comment: `Décision ${decision}`,
    })
  )) as Json;
}

async function rejects(
  p: Promise<unknown>
): Promise<{ status?: number; code?: string; message: string }> {
  try {
    await p;
  } catch (e) {
    return e as { status?: number; code?: string; message: string };
  }
  throw new Error("L'appel aurait dû être refusé.");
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
  for (const code of ['TESTD1-CREDIT', 'TESTD1-GROUPE']) {
    await admin.query(
      `DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE code = $1)`,
      [code]
    );
    await admin.query(
      `DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE code = $1)`,
      [code]
    );
    await admin.query(`DELETE FROM products WHERE code = $1`, [code]);
  }

  agenceId = await createStructureRow(admin, 'Agence D1', 'agence', undefined, 'Dakar');
  agentId = await createUser(admin, 'agent-d1@test.test', 'hash', agenceId);
  approverId = await createUser(admin, 'approver-d1@test.test', 'hash', agenceId);
  plainId = await createUser(admin, 'plain-d1@test.test', 'hash', agenceId);
  limitedId = await createUser(admin, 'limited-d1@test.test', 'hash', agenceId);

  const fullRole = await createTestRole(admin, 'agent_d1', 'Agent crédit D1', {
    permissions: [
      { module: 'credits', action: 'lire' },
      { module: 'credits', action: 'creer' },
      { module: 'credits', action: 'evaluer' },
      { module: 'credits', action: 'decider' },
      { module: 'credits', action: 'octroyer' },
      { module: 'remboursements', action: 'lire' },
      { module: 'caisse', action: 'encaisser' },
    ],
  });
  await assignRole(admin, agentId, fullRole);
  const limitedRole = await createTestRole(admin, 'limite_d1', 'Décideur plafonné D1', {
    permissions: [
      { module: 'credits', action: 'lire' },
      { module: 'credits', action: 'decider' },
    ],
  });
  await assignRole(admin, limitedId, limitedRole);
  await admin.query(
    `INSERT INTO role_delegations (role_id, action, max_amount) VALUES ($1, 'credits.decider', 100000)`,
    [limitedRole]
  );

  const p = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('TESTD1-CREDIT', 'Crédit D1', 'credit_individuel', 'actif') RETURNING id`
  );
  productId = p.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'montant_min', '{"v":100000}'),
     ($1, 'montant_max', '{"v":2000000}'),
     ($1, 'duree_min', '{"v":1}'),
     ($1, 'duree_max', '{"v":12}'),
     ($1, 'taux', '{"mode":"degressif","valeur":24}'),
     ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}'),
     ($1, 'garantie_obligatoire', '{"obligatoire":true}')`,
    [productId]
  );
  await admin.query(
    `INSERT INTO product_fees (product_id, fee_type, mode, value, imputation) VALUES
     ($1, 'dossier', 'pourcentage', 2, 'client')`,
    [productId]
  );
  const gp = await admin.query<{ id: string }>(
    `INSERT INTO products (code, name, type, status)
     VALUES ('TESTD1-GROUPE', 'Crédit groupe D1', 'credit_groupe', 'actif') RETURNING id`
  );
  groupProductId = gp.rows[0].id;
  await admin.query(
    `INSERT INTO product_parameters (product_id, key, value) VALUES
     ($1, 'taux', '{"mode":"degressif","valeur":18}'),
     ($1, 'echeances', '{"frequence":"mensuel","amortissement":"constant"}')`,
    [groupProductId]
  );

  clientId = (
    await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
       VALUES ($1, 'Awa', 'Diop', '771234601', 'valide', 'client') RETURNING id`,
      [agenceId]
    )
  ).rows[0].id;
  await admin.query(
    `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
     VALUES ($1, 'piece_identite', 'valide', 's3://test/awa.png', now() + interval '1 year')`,
    [clientId]
  );
  noKycClientId = (
    await admin.query<{ id: string }>(
      `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
       VALUES ($1, 'Jean', 'SansKyc', '771234602', 'a_valider', 'prospect') RETURNING id`,
      [agenceId]
    )
  ).rows[0].id;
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

describe('Brouillon et soumission', () => {
  it('un brouillon est créé sans contrôle KYC, modifiable, puis soumis (KYC exigé à la soumission)', async () => {
    if (!reachable) return;
    const id = await newDraft(300_000, 6, noKycClientId);
    let d = await detail(id);
    expect(d.application.status).toBe('brouillon');
    expect(d.available.edit).toBe(true);

    await as(agentId, () => credits.patchApplication(req(agentId), id, { amount: 400_000 }));
    d = await detail(id);
    expect(d.application.amount).toBe(400_000);

    const err = await rejects(as(agentId, () => credits.submitDraftRoute(req(agentId), id, {})));
    expect(err.status).toBe(422);
    expect(err.message).toMatch(/KYC/);
  });

  it('refuse une modification hors bornes du produit et la modification d’une demande soumise', async () => {
    if (!reachable) return;
    const id = await newDraft();
    const bad = await rejects(
      as(agentId, () => credits.patchApplication(req(agentId), id, { amount: 50_000 }))
    );
    expect(bad.code).toBe('out_of_bounds');
    await submitIt(id);
    const locked = await rejects(
      as(agentId, () => credits.patchApplication(req(agentId), id, { amount: 450_000 }))
    );
    expect(locked.status).toBe(409);
    const again = await rejects(as(agentId, () => credits.submitDraftRoute(req(agentId), id, {})));
    expect(again.status).toBe(409);
  });

  it('dépôt direct (sans brouillon) : statut soumise, contrat HTTP inchangé', async () => {
    if (!reachable) return;
    // Phase 7 (fin-B4) : `clientId` porte déjà une demande 'soumise' des tests
    // précédents de ce describe — avec le contrôle de doublon désormais actif
    // dans submitApplication, un second dépôt sur le même client/produit est
    // refusé à bon droit. Client dédié pour isoler ce test du doublon.
    const freshClientId = (
      await admin.query<{ id: string }>(
        `INSERT INTO clients (structure_id, first_name, last_name, phone, kyc_status, status)
         VALUES ($1, 'Fatou', 'DirectSubmit', '771234699', 'valide', 'client') RETURNING id`,
        [agenceId]
      )
    ).rows[0].id;
    await admin.query(
      `INSERT INTO client_documents (client_id, document_type, status, storage_ref, valid_until)
       VALUES ($1, 'piece_identite', 'valide', 's3://test/fatou-direct.png', now() + interval '1 year')`,
      [freshClientId]
    );
    const r = (await as(agentId, () =>
      credits.submit(req(agentId), {
        clientId: freshClientId,
        productId,
        amount: 500_000,
        duration: 6,
      })
    )) as Json;
    expect(r.application.status).toBe('soumise');
  });
});

describe('Circuit complet : saisie → décaissement', () => {
  let applicationId = '';
  let contractId = '';

  it('évalue, garantit, vote, décide (double validation + OTP), octroie et décaisse', async () => {
    if (!reachable) return;
    applicationId = await newDraft(600_000, 6);
    await as(agentId, () => credits.patchApplication(req(agentId), applicationId, { duration: 6 }));
    await submitIt(applicationId);

    // Produit à garantie obligatoire : la décision est bloquée sans garantie.
    await as(agentId, () =>
      credits.evaluate(req(agentId), applicationId, {
        monthlyIncome: 300_000,
        monthlyExpenses: 120_000,
        fiveC: { character: 'ok' },
        recommendation: 'favorable',
        justification: 'RND positif',
      })
    );
    await as(agentId, () =>
      credits.vote(req(agentId), applicationId, { vote: 'pour', comment: 'Solide' })
    );
    const noGuarantee = await rejects(decide(applicationId, 'approuvee'));
    expect(noGuarantee.code).toBe('guarantee_required');

    await as(agentId, () =>
      credits.guarantee(req(agentId), {
        applicationId,
        type: 'caution',
        description: 'Caution solidaire — M. Fall',
        valuation: 300_000,
      })
    );

    const same = await rejects(
      as(agentId, () =>
        credits.decide(req(agentId), applicationId, {
          approvedBy: agentId,
          otpCode: '000000',
          decision: 'approuvee',
        })
      )
    );
    expect(same.message).toMatch(/deux personnes distinctes/);

    const decided = await decide(applicationId, 'approuvee');
    expect(decided.application.status).toBe('approuvee');

    // Octroi : structure par défaut = agence du client ; garantie copiée au contrat.
    const grant = (await as(agentId, () => credits.grant(req(agentId), applicationId, {}))) as Json;
    contractId = grant.contract.contractId as string;
    const twice = await rejects(as(agentId, () => credits.grant(req(agentId), applicationId, {})));
    expect(twice.code).toBe('already_granted');

    const gar = (await as(agentId, () =>
      credits.contractGuarantees(req(agentId), contractId)
    )) as Json;
    expect(gar.guarantees).toHaveLength(1);
    expect(gar.guarantees[0].valuation).toBe(300_000);

    await otp(agentId, 'decaissement');
    const disb = (await as(agentId, () =>
      credits.disburse(req(agentId), contractId, { channel: 'mobile_money', otpCode: '000000' })
    )) as Json;
    expect(disb.disbursement.status).toBe('en_attente');
  });

  it('le détail de la demande restitue la frise, l’évaluation, les votes, la décision et le contrat', async () => {
    if (!reachable) return;
    const d = await detail(applicationId);
    const kinds = (d.events as Json[]).map(e => e.kind);
    expect(kinds).toEqual([
      'brouillon',
      'modifiee',
      'soumise',
      'evaluee',
      'vote',
      'garantie',
      'decision',
      'octroyee',
      'decaissee',
    ]);
    expect((d.events as Json[]).every(e => e.createdAt && e.actorName !== undefined)).toBe(true);
    expect(d.evaluations).toHaveLength(1);
    expect(d.evaluations[0].rnd).toBe(180_000);
    expect(d.votes.tally.pour).toBe(1);
    expect(d.decisions[0].decision).toBe('approuvee');
    expect(d.decisions[0].approvedBy).toBe(approverId);
    expect(d.contract.id).toBe(contractId);
    expect(d.contract.disbursements).toHaveLength(1);
    // La garantie déclarée à la demande est rattachée au contrat à l'octroi (pas de doublon).
    expect(d.guarantees).toHaveLength(1);
    expect(d.guarantees[0]).toMatchObject({ source: 'demande', status: 'constituee' });
    expect(d.available.grant).toBe(false);
    expect(d.available.disburse).toBe(false);
    expect(d.application.product.guaranteeRequired).toBe(true);
  });

  it('le détail du contrat donne le tableau d’amortissement complet', async () => {
    if (!reachable) return;
    const c = (await as(agentId, () => credits.contractDetail(req(agentId), contractId))) as Json;
    expect(c.contract.applicationId).toBe(applicationId);
    expect(c.contract.maturityDate).toBeTruthy();
    expect(c.schedule).toHaveLength(6);
    expect(c.schedule[0].n).toBe(1);
    expect(c.schedule.every((s: Json) => s.status === 'a_venir' && s.remaining === s.total)).toBe(
      true
    );
    expect(c.totals.principal).toBeCloseTo(600_000, 0);
    expect(c.totals.interest).toBeGreaterThan(0);
    expect(c.totals.remaining).toBeCloseTo(c.totals.total, 2);
    expect(c.totals.outstandingPrincipal).toBeCloseTo(600_000, 0);
    expect(c.disbursements).toHaveLength(1);
    expect(c.guarantees).toHaveLength(1);

    const unknown = await rejects(
      as(agentId, () =>
        credits.contractDetail(req(agentId), '00000000-0000-4000-8000-000000000000')
      )
    );
    expect(unknown.status).toBe(404);
    const malformed = await rejects(
      as(agentId, () => credits.contractDetail(req(agentId), 'pas-un-uuid'))
    );
    expect(malformed.status).toBe(404);
  });

  it('remboursements : devis, anticipation partielle, moratoire, rééchelonnement puis solde', async () => {
    if (!reachable) return;
    const quote = await as(agentId, () => quoteEarlyRepayment(contractId));
    expect(quote.totalDue).toBeGreaterThan(600_000);

    // Anticipation partielle : réduit les échéances à venir, versement tracé.
    const early = (await as(agentId, () =>
      repayments.early(req(agentId), contractId, { amount: 100_000, channel: 'mobile_money' })
    )) as Json;
    expect(early.repayment.id).toBeTruthy();
    const tooHigh = await rejects(
      as(agentId, () =>
        repayments.early(req(agentId), contractId, { amount: 9_000_000, channel: 'mobile_money' })
      )
    );
    expect(tooHigh.code).toBe('amount_too_high');

    // Moratoire : motif et durée obligatoires, les prochaines échéances sont suspendues.
    const noReason = await rejects(
      as(agentId, () => repayments.moratorium(req(agentId), contractId, { months: 1 }))
    );
    expect(noReason.status).toBe(400);
    await as(agentId, () =>
      repayments.moratorium(req(agentId), contractId, { months: 1, reason: 'Aléa de récolte' })
    );
    let c = (await as(agentId, () => credits.contractDetail(req(agentId), contractId))) as Json;
    expect(c.totals.suspendedCount).toBe(1);

    // Rééchelonnement : demande enregistrée, un seul par contrat.
    const resch = await as(agentId, () =>
      requestRescheduling({ contractId, requestedBy: agentId, downPayment: 20_000, months: 3 })
    );
    expect(resch.status).toBe('demandee');
    const second = await rejects(
      as(agentId, () =>
        requestRescheduling({ contractId, requestedBy: agentId, downPayment: 0, months: 3 })
      )
    );
    expect(second.code).toBe('max_rescheduling');

    // Encaissement du solde : toutes les échéances soldées → contrat « solde ».
    const remaining = c.totals.remaining as number;
    const pay = (await as(agentId, () =>
      repayments.repay(req(agentId), {
        contractId,
        amount: remaining + 200_000,
        channel: 'mobile_money',
      })
    )) as Json;
    expect(pay.repayment.allocated.length).toBeGreaterThan(0);
    c = (await as(agentId, () => credits.contractDetail(req(agentId), contractId))) as Json;
    expect(c.contract.status).toBe('solde');
    expect(c.repayments.length).toBeGreaterThanOrEqual(2);
    const after = await rejects(
      as(agentId, () =>
        repayments.repay(req(agentId), { contractId, amount: 1_000, channel: 'mobile_money' })
      )
    );
    expect(after.status).toBe(409);
  });
});

describe('Annulation et compléments', () => {
  it('annule avec un motif obligatoire, une seule fois, et seulement avant la décision', async () => {
    if (!reachable) return;
    const id = await newDraft();
    await submitIt(id);
    const noReason = await rejects(
      as(agentId, () => credits.cancel(req(agentId), id, { reason: ' ' }))
    );
    expect(noReason.status).toBe(400);
    const r = (await as(agentId, () =>
      credits.cancel(req(agentId), id, { reason: 'Le client renonce' })
    )) as Json;
    expect(r.application.status).toBe('annulee');
    const d = await detail(id);
    expect(d.application.cancelledReason).toBe('Le client renonce');
    expect(d.available.cancel).toBe(false);
    const last = (d.events as Json[]).at(-1) as Json;
    expect(last.kind).toBe('annulee');
    expect(last.comment).toBe('Le client renonce');
    const again = await rejects(
      as(agentId, () => credits.cancel(req(agentId), id, { reason: 'Encore' }))
    );
    expect(again.status).toBe(409);
    // Une demande annulée ne peut plus être évaluée.
    const ev = await rejects(
      as(agentId, () =>
        credits.evaluate(req(agentId), id, { monthlyIncome: 1, monthlyExpenses: 0 })
      )
    );
    expect(ev.status).toBe(409);
  });

  it('une demande approuvée ne peut plus être annulée', async () => {
    if (!reachable) return;
    const id = await newDraft();
    await submitIt(id);
    await as(agentId, () =>
      credits.guarantee(req(agentId), { applicationId: id, type: 'caution', valuation: 1000 })
    );
    await decide(id, 'approuvee');
    const err = await rejects(
      as(agentId, () => credits.cancel(req(agentId), id, { reason: 'Trop tard' }))
    );
    expect(err.status).toBe(409);
  });

  it('compléments : demandés par la décision, fournis par l’agent, visibles dans l’historique', async () => {
    if (!reachable) return;
    const id = await newDraft();
    await submitIt(id);
    const d1 = await decide(id, 'complements');
    expect(d1.application.status).toBe('complements');
    expect((await detail(id)).available.respondComplements).toBe(true);

    const empty = await rejects(as(agentId, () => credits.complements(req(agentId), id, {})));
    expect(empty.status).toBe(400);
    const r = (await as(agentId, () =>
      credits.complements(req(agentId), id, {
        comment: 'Relevé de compte joint',
        pieces: [{ name: 'Relevé 3 mois', ref: 's3://test/releve.pdf' }, 'Facture'],
      })
    )) as Json;
    expect(r.application.status).toBe('en_evaluation');
    const d = await detail(id);
    const kinds = (d.events as Json[]).map(e => e.kind);
    expect(kinds).toEqual(['brouillon', 'soumise', 'decision', 'complements_fournis']);
    const provided = (d.events as Json[]).at(-1) as Json;
    expect(provided.comment).toBe('Relevé de compte joint');
    expect(provided.payload.pieces).toHaveLength(2);
    const again = await rejects(
      as(agentId, () => credits.complements(req(agentId), id, { comment: 'Re' }))
    );
    expect(again.status).toBe(409);
  });
});

describe('Crédit de groupe', () => {
  let groupId = '';
  let inactiveGroupId = '';

  it('exige un groupe actif dont le demandeur est membre', async () => {
    if (!reachable) return;
    groupId = (
      await admin.query<{ id: string }>(
        `INSERT INTO solidary_groups (name, product_id, status) VALUES ('Groupe Teranga', $1, 'actif') RETURNING id`,
        [groupProductId]
      )
    ).rows[0].id;
    inactiveGroupId = (
      await admin.query<{ id: string }>(
        `INSERT INTO solidary_groups (name, product_id, status) VALUES ('Groupe clos', $1, 'clos') RETURNING id`,
        [groupProductId]
      )
    ).rows[0].id;
    await admin.query(
      `INSERT INTO group_members (group_id, client_id, status) VALUES ($1, $2, 'actif'), ($3, $2, 'actif')`,
      [groupId, clientId, inactiveGroupId]
    );

    const base = { clientId, productId: groupProductId, amount: 200_000, duration: 6, draft: true };
    const missing = await rejects(as(agentId, () => credits.submit(req(agentId), base)));
    expect(missing.code).toBe('group_required');

    const notMember = await rejects(
      as(agentId, () => credits.submit(req(agentId), { ...base, clientId: noKycClientId, groupId }))
    );
    expect(notMember.code).toBe('not_group_member');

    const inactive = await rejects(
      as(agentId, () => credits.submit(req(agentId), { ...base, groupId: inactiveGroupId }))
    );
    expect(inactive.code).toBe('group_inactive');

    const unknown = await rejects(
      as(agentId, () =>
        credits.submit(req(agentId), { ...base, groupId: '00000000-0000-4000-8000-000000000000' })
      )
    );
    expect(unknown.status).toBe(404);

    const ok = (await as(agentId, () =>
      credits.submit(req(agentId), { ...base, groupId })
    )) as Json;
    const d = await detail(ok.application.id as string);
    expect(d.application.group).toEqual({ id: groupId, name: 'Groupe Teranga' });
    expect(d.application.product.type).toBe('credit_groupe');

    // À l'octroi, le groupe emprunteur est porté par le contrat (contracts.group_id).
    const appId = ok.application.id as string;
    await as(agentId, () => credits.submitDraftRoute(req(agentId), appId, {}));
    await decide(appId, 'approuvee');
    const granted = (await as(agentId, () => credits.grant(req(agentId), appId, {}))) as Json;
    const gc = await admin.query<{ group_id: string }>(
      'SELECT group_id FROM contracts WHERE id = $1::uuid',
      [granted.contract.contractId]
    );
    expect(gc.rows[0].group_id).toBe(groupId);
    // Un brouillon reste modifiable : on en crée un autre pour tester le retrait du groupe.
    const draft2 = (await as(agentId, () =>
      credits.submit(req(agentId), { ...base, groupId })
    )) as Json;
    // Retirer le groupe d'un produit de groupe est refusé à la modification.
    const detach = await rejects(
      as(agentId, () =>
        credits.patchApplication(req(agentId), draft2.application.id as string, { groupId: null })
      )
    );
    expect(detach.code).toBe('group_required');
  });

  it('refuse un groupe sur un produit individuel', async () => {
    if (!reachable) return;
    const err = await rejects(
      as(agentId, () =>
        credits.submit(req(agentId), {
          clientId,
          productId,
          amount: 300_000,
          duration: 6,
          groupId,
          draft: true,
        })
      )
    );
    expect(err.code).toBe('group_not_allowed');
  });
});

describe('Permissions et délégations', () => {
  it('refuse les utilisateurs sans permission sur chaque route du circuit', async () => {
    if (!reachable) return;
    const id = await newDraft();
    const calls: [string, () => Promise<unknown>][] = [
      ['credits.lire', () => credits.getApplication(req(plainId), id)],
      ['credits.creer', () => credits.patchApplication(req(plainId), id, { amount: 300_000 })],
      ['credits.creer', () => credits.submitDraftRoute(req(plainId), id, {})],
      ['credits.creer', () => credits.cancel(req(plainId), id, { reason: 'test' })],
      ['credits.creer', () => credits.complements(req(plainId), id, { comment: 'x' })],
      [
        'credits.evaluer',
        () => credits.evaluate(req(plainId), id, { monthlyIncome: 1, monthlyExpenses: 0 }),
      ],
      ['credits.decider', () => credits.vote(req(plainId), id, { vote: 'pour' })],
      ['credits.octroyer', () => credits.grant(req(plainId), id, {})],
      ['credits.lire', () => credits.contractDetail(req(plainId), id)],
      ['credits.lire', () => credits.contractGuarantees(req(plainId), id)],
    ];
    for (const [perm, fn] of calls) {
      const err = await rejects(as(plainId, fn));
      expect(err.status).toBe(403);
      expect(err.message).toContain(`Permission ${perm} requise`);
    }
    // La demande n'a pas été touchée.
    expect((await detail(id)).application.status).toBe('brouillon');
  });

  it('plafonne la décision selon la délégation par montant du rôle', async () => {
    if (!reachable) return;
    const id = await newDraft(500_000, 6);
    await submitIt(id);
    await as(agentId, () =>
      credits.guarantee(req(agentId), { applicationId: id, type: 'caution', valuation: 1000 })
    );
    const over = await rejects(decide(id, 'approuvee', limitedId));
    expect(over.status).toBe(403);
    expect(over.code).toBe('delegation_exceeded');
    // Un refus n'est pas plafonné.
    const refused = await decide(id, 'refusee', limitedId);
    expect(refused.application.status).toBe('refusee');
  });
});

describe('Liste des demandes', () => {
  it('filtre par statut et expose le groupe', async () => {
    if (!reachable) return;
    const all = (await as(agentId, () => credits.listApplicationsRoute(req(agentId)))) as Json;
    expect(all.applications.length).toBeGreaterThan(5);
    const cancelled = (await as(agentId, () =>
      credits.listApplicationsRoute(req(agentId), 'annulee')
    )) as Json;
    expect(cancelled.applications.length).toBeGreaterThan(0);
    expect(cancelled.applications.every((a: Json) => a.status === 'annulee')).toBe(true);
    const bad = await rejects(
      as(agentId, () => credits.listApplicationsRoute(req(agentId), 'nimporte'))
    );
    expect(bad.status).toBe(400);
  });
});
