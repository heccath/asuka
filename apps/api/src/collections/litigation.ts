// Service Contentieux & Radiation — Sprint 14–15 (US-O-26 → 32, US-C-39 → 45,
// collections.md §3-4, §7 ; client-lifecycle.md §9).
//  - Contentieux (US-O-26/29) : dossier à J+30 (examen manuel), chronologie
//    (événements), frais imputés (règle produit : client par défaut) ;
//  - Rééchelonnement (US-O-27) : apport obligatoire, compteur max 1 (§9.4),
//    nouvel échéancier généré à l'approbation (schedule_type 'reechelonne') ;
//  - Réalisation de garantie (US-O-30) : cycle mise en demeure → évaluation →
//    vente, produit réparti (solde dû / surplus restitué) ;
//  - Radiation (US-O-31) : double validation (2 approbateurs + OTP), écriture
//    comptable D 651 | C 411, créance suivie hors bilan (contrat 'radie') ;
//  - Fin de cycle (SP15-T1, US-C-43 → 45) : clôture contrat (solde = 0) +
//    libération des garanties, clôture relation (purge KYC 5 ans), historique.
import { and, desc, eq, ne, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import {
  arrears,
  clients,
  collectionActions,
  contracts,
  guarantees,
  installments,
  loanSchedules,
  litigationCases,
  litigationCosts,
  litigationEvents,
  reschedulings,
  writeOffs,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';

/** Erreur métier : 404 si l'objet est inconnu, 400 sinon (jamais de 500 sur une saisie). */
function bad(message: string): HttpError {
  return /inconnu/i.test(message)
    ? new HttpError(message, 404, 'not_found')
    : new HttpError(message, 400, 'bad_request');
}

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

async function currentStructureId(): Promise<string | null> {
  const db = getDb();
  const rows = await db
    .execute<{ id: string | null }>(sql`SELECT app_current_structure()::text AS id`)
    .then(r => r.rows[0]);
  return rows?.id ?? null;
}

/** Solde restant dû d'un contrat (échéances non soldées, hors suspendues). */
async function contractBalance(contractId: string): Promise<number> {
  const db = getDb();
  const rows = await db
    .select({
      total: installments.total,
      paid: installments.paidAmount,
    })
    .from(installments)
    .innerJoin(loanSchedules, eq(loanSchedules.id, installments.scheduleId))
    .where(and(eq(loanSchedules.contractId, contractId), ne(installments.status, 'suspendue')));
  return roundMoney(rows.reduce((s, r) => s + (Number(r.total) - Number(r.paid)), 0));
}

// ---------------------------------------------------------------------------
// US-O-26/29 — Contentieux (dossier + chronologie + frais)
// ---------------------------------------------------------------------------

/**
 * Passage en contentieux (US-O-26) : exige un impayé ≥ J+30 (examen manuel) ;
 * crée le dossier, impute les frais d'ouverture (règle produit, client par
 * défaut) et bascule le contrat en statut 'contentieux'.
 */
export async function openLitigationCase(
  contractId: string,
  openedBy: string,
  openingCost = 0
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const overdue = await db
    .select({ id: arrears.id })
    .from(arrears)
    .where(and(eq(arrears.contractId, contractId), sql`${arrears.daysOverdue} >= 30`))
    .limit(1);
  if (!overdue[0]) {
    throw bad('Passage en contentieux impossible : aucun impayé ≥ J+30 (US-O-26).');
  }
  const contract = await db
    .select({ status: contracts.status })
    .from(contracts)
    .where(eq(contracts.id, contractId))
    .limit(1)
    .then(r => r[0]);
  if (contract?.status === 'contentieux') throw bad('Contrat déjà en contentieux.');
  if (contract?.status === 'radie' || contract?.status === 'cloture') {
    throw bad(`Contrat ${contract.status} : contentieux impossible.`);
  }

  const rows = await db
    .insert(litigationCases)
    .values({ contractId, openedBy, status: 'ouvert' })
    .returning({ id: litigationCases.id, status: litigationCases.status });
  if (openingCost > 0) {
    await db.insert(litigationCosts).values({
      caseId: rows[0].id,
      costType: 'ouverture',
      amount: String(openingCost),
      imputation: 'client',
    });
    await db
      .update(litigationCases)
      .set({ totalCosts: String(openingCost) })
      .where(eq(litigationCases.id, rows[0].id));
  }
  await db.update(contracts).set({ status: 'contentieux' }).where(eq(contracts.id, contractId));
  await auditWrite({
    entityType: 'litigation_cases',
    entityId: rows[0].id,
    action: 'opened',
    after: { contractId, openingCost },
  });
  return { id: rows[0].id, status: rows[0].status };
}

export async function listLitigationCases() {
  const db = getDb();
  return db
    .select({
      id: litigationCases.id,
      contractId: litigationCases.contractId,
      openedAt: litigationCases.openedAt,
      status: litigationCases.status,
      totalCosts: litigationCases.totalCosts,
      recovered: litigationCases.recovered,
      contractNo: contracts.contractNo,
    })
    .from(litigationCases)
    .innerJoin(contracts, eq(contracts.id, litigationCases.contractId))
    .orderBy(desc(litigationCases.openedAt));
}

export async function getLitigationCase(id: string) {
  const db = getDb();
  const theCase = await db
    .select()
    .from(litigationCases)
    .where(eq(litigationCases.id, id))
    .limit(1)
    .then(r => r[0]);
  if (!theCase) throw bad('Dossier contentieux inconnu.');
  const events = await db
    .select()
    .from(litigationEvents)
    .where(eq(litigationEvents.caseId, id))
    .orderBy(desc(litigationEvents.eventAt));
  const costs = await db.select().from(litigationCosts).where(eq(litigationCosts.caseId, id));
  // D3 : garanties du contrat (réalisation à l'écran) + identité du contrat.
  const gs = await db
    .select({
      id: guarantees.id,
      type: guarantees.type,
      description: guarantees.description,
      valuation: guarantees.valuation,
      status: guarantees.status,
      realization: guarantees.realization,
    })
    .from(guarantees)
    .where(eq(guarantees.contractId, theCase.contractId));
  const contract = await db
    .select({
      contractNo: contracts.contractNo,
      status: contracts.status,
      amount: contracts.amount,
    })
    .from(contracts)
    .where(eq(contracts.id, theCase.contractId))
    .limit(1)
    .then(r => r[0] ?? null);
  const balance = await contractBalance(theCase.contractId);
  return { ...theCase, events, costs, guarantees: gs, contract, balance };
}

/** Demandes de rééchelonnement (D3) : file d'approbation. */
export async function listReschedulings() {
  return getDb()
    .select({
      id: reschedulings.id,
      contractId: reschedulings.contractId,
      contractNo: contracts.contractNo,
      downPayment: reschedulings.downPayment,
      status: reschedulings.status,
      counter: reschedulings.counter,
      createdAt: reschedulings.createdAt,
    })
    .from(reschedulings)
    .innerJoin(contracts, eq(contracts.id, reschedulings.contractId))
    .orderBy(desc(reschedulings.createdAt));
}

/** Approbateurs possibles d'une radiation : utilisateurs actifs portant recouvrement.executer. */
/** BUG B23 (campagne de recette) : la double validation d'une radiation
 *  (US-O-31) exige deux personnes distinctes, n'importe où dans l'IMF —
 *  pas seulement dans l'agence de l'acteur courant. Une lecture scopée
 *  par la RLS structure (`getDb()`) rendait TOUT second approbateur
 *  invisible pour `recouvrement`/`chef_agence`, y compris `dg` (sans
 *  structure posée, donc hors du sous-arbre visible d'un acteur scopé) —
 *  la fonctionnalité devenait impraticable pour quiconque n'était pas
 *  déjà un acteur non restreint. `getPrisma()` est utilisé ici
 *  volontairement : ce chemin hors-RLS est documenté (`db/prisma-
 *  client.ts`) et approprié pour une recherche délibérément transverse
 *  aux agences, comme la liste des rôles/utilisateurs globale du portail. */
export async function listWriteOffApprovers(exceptUserId: string) {
  const rows = await getPrisma().$queryRaw<{ id: string; name: string }[]>`
    SELECT u.id::text AS id,
           COALESCE(NULLIF(trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''),
                    u.email) AS name
      FROM users u
     WHERE u.deleted_at IS NULL AND u.status = 'actif' AND u.id <> ${exceptUserId}::uuid
       AND EXISTS (SELECT 1 FROM app_user_permissions(u.id)
                    WHERE module = 'recouvrement' AND action = 'executer')
     ORDER BY 2`;
  return rows;
}

/** Envoie l'OTP de seconde validation au second approbateur (purpose `write_off`). */
export async function requestWriteOffOtp(
  writeoffId: string,
  secondApprover: string,
  requestedBy: string
): Promise<{ expiresIn: number }> {
  if (secondApprover === requestedBy) {
    throw bad('Double validation impossible : approbateurs identiques (US-O-31).');
  }
  const db = getDb();
  const wo = await db
    .select({ status: writeOffs.status })
    .from(writeOffs)
    .where(eq(writeOffs.id, writeoffId))
    .limit(1)
    .then(r => r[0]);
  if (!wo) throw bad('Proposition de radiation inconnue.');
  if (wo.status !== 'proposee') throw bad(`Radiation déjà ${wo.status}.`);
  // BUG B23 : même raison que listWriteOffApprovers — recherche hors RLS,
  // délibérément transverse aux agences.
  const target = await getPrisma().$queryRaw<{ recipient: string | null }[]>`
    SELECT COALESCE(u.phone, u.email) AS recipient FROM users u
     WHERE u.id = ${secondApprover}::uuid AND u.deleted_at IS NULL AND u.status = 'actif'
       AND EXISTS (SELECT 1 FROM app_user_permissions(u.id)
                    WHERE module = 'recouvrement' AND action = 'executer')`;
  if (!target[0]) throw bad('Second approbateur inconnu ou sans droit de radiation.');
  const { requestOtp } = await import('../auth/service.js');
  return requestOtp(secondApprover, 'write_off', target[0].recipient ?? 'utilisateur');
}

/** Chronologie du dossier (US-O-29) : huissier, audiences, décisions… */
export async function addLitigationEvent(
  caseId: string,
  input: { eventType: string; description?: string; amount?: number },
  _userId: string
): Promise<{ id: string }> {
  const db = getDb();
  const rows = await db
    .insert(litigationEvents)
    .values({
      caseId,
      eventType: input.eventType,
      description: input.description ?? null,
      amount: input.amount != null ? String(input.amount) : null,
    })
    .returning({ id: litigationEvents.id });
  await db
    .update(litigationCases)
    .set({ updatedAt: new Date() })
    .where(eq(litigationCases.id, caseId));
  await auditWrite({
    entityType: 'litigation_events',
    entityId: rows[0].id,
    action: 'added',
    after: { caseId },
  });
  return { id: rows[0].id };
}

/** Frais contentieux (US-O-29) — imputation selon la règle produit. */
export async function addLitigationCost(
  caseId: string,
  input: { costType: string; amount: number; imputation?: 'client' | 'imf' },
  _userId: string
): Promise<{ id: string }> {
  const db = getDb();
  if (!Number.isFinite(input.amount) || input.amount < 0) throw bad('Montant de frais invalide.');
  const rows = await db
    .insert(litigationCosts)
    .values({
      caseId,
      costType: input.costType,
      amount: String(input.amount),
      imputation: input.imputation ?? 'client',
    })
    .returning({ id: litigationCosts.id });
  const totals = await db
    .select({ sum: sql<string>`COALESCE(SUM(amount), 0)::text` })
    .from(litigationCosts)
    .where(eq(litigationCosts.caseId, caseId));
  await db
    .update(litigationCases)
    .set({ totalCosts: totals[0].sum, updatedAt: new Date() })
    .where(eq(litigationCases.id, caseId));
  await auditWrite({
    entityType: 'litigation_costs',
    entityId: rows[0].id,
    action: 'added',
    after: { caseId },
  });
  return { id: rows[0].id };
}

// ---------------------------------------------------------------------------
// US-O-27 — Rééchelonnement (apport obligatoire, compteur max 1)
// ---------------------------------------------------------------------------

/**
 * Demande de rééchelonnement (US-O-27) : apport (down_payment) obligatoire et
 * compteur < 1 par défaut (§9.4 — max 1). Le nouvel échéancier est généré à
 * l'approbation (type 'reechelonne').
 */
export async function requestRescheduling(
  contractId: string,
  input: { downPayment: number; requestedBy: string }
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (!Number.isFinite(input.downPayment) || input.downPayment <= 0) {
    throw bad('Rééchelonnement : apport (down_payment) positif obligatoire (US-O-27).');
  }
  const balance = await contractBalance(contractId);
  if (balance <= 0) throw bad('Rééchelonnement impossible : contrat soldé.');

  // Quota : seules les demandes APPROUVÉES consomment le compteur (une demande
  // refusée ne bloque pas les suivantes — collections.md §9.4).
  const approved = await db
    .select({ id: reschedulings.id })
    .from(reschedulings)
    .where(and(eq(reschedulings.contractId, contractId), eq(reschedulings.status, 'approuvee')))
    .limit(1);
  if (approved[0]) {
    throw bad('Rééchelonnement refusé : nombre maximal atteint (1 par défaut, §9.4).');
  }
  const latest = await db
    .select({ counter: reschedulings.counter })
    .from(reschedulings)
    .where(eq(reschedulings.contractId, contractId))
    .orderBy(desc(reschedulings.counter))
    .limit(1);
  const counter = (latest[0]?.counter ?? 0) + 1;

  const rows = await db
    .insert(reschedulings)
    .values({
      contractId,
      requestedBy: input.requestedBy,
      downPayment: String(input.downPayment),
      counter: counter + 1,
      status: 'demandee',
    })
    .returning({ id: reschedulings.id, status: reschedulings.status });
  await auditWrite({
    entityType: 'reschedulings',
    entityId: rows[0].id,
    action: 'requested',
    after: { contractId, downPayment: input.downPayment },
  });
  return { id: rows[0].id, status: rows[0].status };
}

/** Génère un nouvel échéancier (amortissement constant sur le solde restant). */
async function generateRescheduledSchedule(
  contractId: string,
  generatedBy: string
): Promise<{ scheduleId: string }> {
  const db = getDb();
  const contract = await db
    .select({
      interestRate: contracts.interestRate,
      maturityDate: contracts.maturityDate,
      amount: contracts.amount,
    })
    .from(contracts)
    .where(eq(contracts.id, contractId))
    .limit(1)
    .then(r => r[0]);
  const schedule = await db
    .insert(loanSchedules)
    .values({ contractId, type: 'reechelonne', generatedBy })
    .returning({ id: loanSchedules.id });

  const balance = await contractBalance(contractId);
  const remainingInst = await db
    .select({
      total: installments.total,
      paid: installments.paidAmount,
      dueDate: installments.dueDate,
    })
    .from(installments)
    .innerJoin(loanSchedules, eq(loanSchedules.id, installments.scheduleId))
    .where(eq(loanSchedules.contractId, contractId));
  const unpaid = remainingInst.filter(r => Number(r.total) - Number(r.paid) > 0.001);
  const duration = Math.max(1, unpaid.length);
  const monthlyRate = Number(contract?.interestRate ?? 0.24) / 12;
  const principalShare = roundMoney(balance / duration);
  let remaining = balance;
  const due = new Date();
  for (let n = 1; n <= duration; n++) {
    due.setMonth(due.getMonth() + 1);
    const interest = roundMoney(remaining * monthlyRate);
    const principal = n === duration ? roundMoney(remaining) : principalShare;
    remaining = roundMoney(remaining - principal);
    await db.insert(installments).values({
      scheduleId: schedule[0].id,
      dueDate: new Date(due),
      principal: String(principal),
      interest: String(interest),
      fees: '0',
      total: String(roundMoney(principal + interest)),
    });
  }
  // Échéances antérieures suspendues (nouvel échéancier prend le relais).
  await db
    .update(installments)
    .set({ status: 'suspendue' })
    .where(
      sql`schedule_id IN (SELECT id FROM loan_schedules WHERE contract_id = ${contractId} AND type != 'reechelonne')`
    );
  return { scheduleId: schedule[0].id };
}

/** Approbation du rééchelonnement (US-O-27) : nouvel échéancier + compteur. */
export async function approveRescheduling(
  id: string,
  approvedBy: string
): Promise<{ status: string }> {
  const db = getDb();
  const req = await db
    .select()
    .from(reschedulings)
    .where(eq(reschedulings.id, id))
    .limit(1)
    .then(r => r[0]);
  if (!req) throw bad('Demande de rééchelonnement inconnue.');
  if (req.status !== 'demandee') throw bad(`Demande déjà ${req.status}.`);

  const { scheduleId } = await generateRescheduledSchedule(req.contractId, approvedBy);
  const rows = await db
    .update(reschedulings)
    .set({ status: 'approuvee', approvedBy, newScheduleId: scheduleId })
    .where(eq(reschedulings.id, id))
    .returning({ status: reschedulings.status });
  await auditWrite({
    entityType: 'reschedulings',
    entityId: id,
    action: 'approved',
    after: { contractId: req.contractId, newScheduleId: scheduleId },
  });
  return { status: rows[0].status };
}

// ---------------------------------------------------------------------------
// US-O-30 — Réalisation d'une garantie
// ---------------------------------------------------------------------------

/**
 * Réalisation d'une garantie (US-O-30) : cycle mise en demeure → évaluation →
 * vente. Le produit est réparti : solde dû recouvré, surplus restitué au
 * client (tracé dans guarantees.realization).
 */
export async function realizeGuarantee(
  guaranteeId: string,
  input: { disposalValue: number; soldTo?: string; realizedBy: string }
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const g = await db
    .select()
    .from(guarantees)
    .where(eq(guarantees.id, guaranteeId))
    .limit(1)
    .then(r => r[0]);
  if (!g) throw bad('Garantie inconnue.');
  if (g.status !== 'constituee' && g.status !== 'en_mise_en_demeure' && g.status !== 'evaluee') {
    throw bad(`Garantie ${g.status} : réalisation impossible.`);
  }
  if (!Number.isFinite(input.disposalValue) || input.disposalValue < 0) {
    throw bad('Produit de réalisation invalide.');
  }
  const balance = await contractBalance(g.contractId);
  const surplus = roundMoney(Math.max(0, input.disposalValue - balance));
  const recovered = roundMoney(Math.min(input.disposalValue, balance));

  // Écriture comptable D 531 | C 411 + imputation chronologique sur les
  // échéances (le produit de vente rembourse la dette — US-O-30).
  if (recovered > 0.001) {
    const { postEntry } = await import('../accounting/service.js');
    const structureId = await currentStructureId();
    await postEntry({
      journal: 'caisse',
      entryDate: new Date(),
      sourceType: 'guarantee_realization',
      sourceId: guaranteeId,
      lines: [
        { accountCode: '531000', debit: recovered, structureId },
        { accountCode: '411000', credit: recovered, structureId },
      ],
      createdBy: input.realizedBy,
    });
    let remaining = recovered;
    const toSettle = await db
      .select({ id: installments.id, due: installments.total, paid: installments.paidAmount })
      .from(installments)
      .innerJoin(loanSchedules, eq(loanSchedules.id, installments.scheduleId))
      .where(and(eq(loanSchedules.contractId, g.contractId), ne(installments.status, 'suspendue')))
      .orderBy(installments.dueDate);
    for (const inst of toSettle) {
      if (remaining <= 0.001) break;
      const outstanding = roundMoney(Number(inst.due) - Number(inst.paid));
      if (outstanding <= 0.001) continue;
      const applied = roundMoney(Math.min(outstanding, remaining));
      remaining = roundMoney(remaining - applied);
      const newPaid = roundMoney(Number(inst.paid) + applied);
      const settled = newPaid >= Number(inst.due) - 0.001;
      await db
        .update(installments)
        .set(
          settled
            ? { paidAmount: String(newPaid), status: 'payee', paidAt: new Date() }
            : { paidAmount: String(newPaid), status: 'partielle' }
        )
        .where(eq(installments.id, inst.id));
    }
  }

  const rows = await db
    .update(guarantees)
    .set({
      status: 'realisee',
      realization: {
        disposalValue: input.disposalValue,
        soldTo: input.soldTo ?? null,
        recovered,
        surplus,
        realizedBy: input.realizedBy,
        realizedAt: new Date().toISOString(),
      },
      updatedAt: new Date(),
    })
    .where(eq(guarantees.id, guaranteeId))
    .returning({ id: guarantees.id, status: guarantees.status });

  // Le dossier contentieux du contrat, s'il existe, reçoit le recouvrement.
  const litigation = await db
    .select({ id: litigationCases.id, recovered: litigationCases.recovered })
    .from(litigationCases)
    .where(eq(litigationCases.contractId, g.contractId))
    .orderBy(desc(litigationCases.openedAt))
    .limit(1);
  if (litigation[0]) {
    await db
      .update(litigationCases)
      .set({ recovered: String(roundMoney(Number(litigation[0].recovered) + recovered)) })
      .where(eq(litigationCases.id, litigation[0].id));
  }
  await auditWrite({
    entityType: 'guarantees',
    entityId: guaranteeId,
    action: 'realized',
    after: { disposalValue: input.disposalValue, recovered, surplus },
  });
  return { id: rows[0].id, status: rows[0].status };
}

// ---------------------------------------------------------------------------
// US-O-31 — Radiation (double validation + OTP, sortie comptable + hors bilan)
// ---------------------------------------------------------------------------

/** Proposition de radiation (US-O-31) — responsable de recouvrement. */
export async function proposeWriteOff(
  contractId: string,
  input: { amount: number; reason: string; proposedBy: string }
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (!Number.isFinite(input.amount) || input.amount <= 0)
    throw bad('Montant de radiation invalide.');
  if (!input.reason || input.reason.trim().length < 3) {
    throw bad('Motif de radiation obligatoire (min. 3 caractères) — US-O-31.');
  }
  const balance = await contractBalance(contractId);
  if (balance <= 0) throw bad('Radiation impossible : contrat soldé.');
  if (input.amount > balance + 0.001) throw bad('Montant de radiation supérieur au solde dû.');
  const rows = await db
    .insert(writeOffs)
    .values({
      contractId,
      proposedBy: input.proposedBy,
      amount: String(input.amount),
      reason: input.reason.trim(),
      status: 'proposee',
    })
    .returning({ id: writeOffs.id, status: writeOffs.status });
  await auditWrite({
    entityType: 'write_offs',
    entityId: rows[0].id,
    action: 'proposed',
    after: { contractId, amount: input.amount },
  });
  return { id: rows[0].id, status: rows[0].status };
}

/**
 * Approbation (US-O-31) : DOUBLE validation — 2 approbateurs distincts, le
 * second valide avec OTP. Écriture D 651 (pertes sur créances) | C 411,
 * créance sortie du bilan et suivie hors bilan (contrat 'radie').
 */
export async function approveWriteOff(
  id: string,
  input: { approvedBy: string; secondApprover: string; otpCode: string }
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (input.approvedBy === input.secondApprover) {
    throw bad('Double validation impossible : approbateurs identiques (US-O-31).');
  }
  const wo = await db
    .select()
    .from(writeOffs)
    .where(eq(writeOffs.id, id))
    .limit(1)
    .then(r => r[0]);
  if (!wo) throw bad('Proposition de radiation inconnue.');
  if (wo.status !== 'proposee') throw bad(`Radiation déjà ${wo.status}.`);
  if (!input.otpCode || input.otpCode.trim().length < 4) {
    throw bad('Code OTP requis pour la seconde validation (US-O-31).');
  }
  if (wo.approvedBy && wo.approvedBy === input.approvedBy) {
    throw bad('Un approbateur ne peut pas valider deux fois (US-O-31).');
  }
  // OTP réellement vérifié (socle auth — purpose write_off, consommé).
  const { verifyOtp } = await import('../auth/service.js');
  await verifyOtp(input.secondApprover, 'write_off', input.otpCode);

  // Écriture comptable : D 651 | C 411 (source idempotente write_off).
  const { postEntry } = await import('../accounting/service.js');
  const structureId = await currentStructureId();
  await postEntry({
    journal: 'operations_diverses',
    entryDate: new Date(),
    sourceType: 'write_off',
    sourceId: id,
    lines: [
      { accountCode: '651000', debit: Number(wo.amount), structureId },
      { accountCode: '411000', credit: Number(wo.amount), structureId },
    ],
    createdBy: input.approvedBy,
  });

  const rows = await db
    .update(writeOffs)
    .set({
      status: 'validee',
      approvedBy: input.approvedBy,
      approvedBy2: input.secondApprover,
      otpVerifiedAt: new Date(),
      offBalanceSince: new Date(new Date().toISOString().slice(0, 10)),
    })
    .where(eq(writeOffs.id, id))
    .returning({ id: writeOffs.id, status: writeOffs.status });
  await db.update(contracts).set({ status: 'radie' }).where(eq(contracts.id, wo.contractId));
  await auditWrite({
    entityType: 'write_offs',
    entityId: id,
    action: 'approved',
    after: {
      contractId: wo.contractId,
      amount: Number(wo.amount),
      secondApprover: input.secondApprover,
    },
  });
  return { id: rows[0].id, status: rows[0].status };
}

export async function rejectWriteOff(
  id: string,
  rejectedBy: string,
  reason: string
): Promise<{ status: string }> {
  const db = getDb();
  const current = await db
    .select({ status: writeOffs.status })
    .from(writeOffs)
    .where(eq(writeOffs.id, id))
    .limit(1)
    .then(r => r[0]);
  if (current && current.status !== 'proposee') throw bad(`Radiation déjà ${current.status}.`);
  const rows = await db
    .update(writeOffs)
    .set({ status: 'rejetee', rejectedBy, rejectedAt: new Date(), reason: reason || null })
    .where(eq(writeOffs.id, id))
    .returning({ status: writeOffs.status });
  if (!rows[0]) throw bad('Proposition de radiation inconnue.');
  await auditWrite({
    entityType: 'write_offs',
    entityId: id,
    action: 'rejected',
    after: { reason },
  });
  return { status: rows[0].status };
}

export async function listWriteOffs() {
  const db = getDb();
  return db
    .select({
      id: writeOffs.id,
      contractId: writeOffs.contractId,
      contractNo: contracts.contractNo,
      amount: writeOffs.amount,
      status: writeOffs.status,
      reason: writeOffs.reason,
      offBalanceSince: writeOffs.offBalanceSince,
      postWriteoffRecovered: writeOffs.postWriteoffRecovered,
      createdAt: writeOffs.createdAt,
    })
    .from(writeOffs)
    .innerJoin(contracts, eq(contracts.id, writeOffs.contractId))
    .orderBy(desc(writeOffs.createdAt));
}

/**
 * Recouvrement après radiation (US-O-31) : encaissé en produits exceptionnels
 * (D caisse | C 771) et le dossier est mis à jour (post_writeoff_recovered).
 */
export async function recordPostWriteoffRecovery(
  id: string,
  input: { amount: number; receivedBy: string }
): Promise<{ status: string; totalRecovered: number }> {
  const db = getDb();
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw bad('Montant encaissé invalide.');
  const wo = await db
    .select()
    .from(writeOffs)
    .where(eq(writeOffs.id, id))
    .limit(1)
    .then(r => r[0]);
  if (!wo) throw bad('Radiation inconnue.');
  if (wo.status !== 'validee') throw bad('Recouvrement post-radiation : radiation non validée.');

  const { postEntry } = await import('../accounting/service.js');
  const structureId = await currentStructureId();
  await postEntry({
    journal: 'caisse',
    entryDate: new Date(),
    sourceType: 'write_off_recovery',
    sourceId: id,
    lines: [
      { accountCode: '531000', debit: input.amount, structureId },
      { accountCode: '771000', credit: input.amount, structureId },
    ],
    createdBy: input.receivedBy,
  });

  const totalRecovered = roundMoney(Number(wo.postWriteoffRecovered) + input.amount);
  const rows = await db
    .update(writeOffs)
    .set({ postWriteoffRecovered: String(totalRecovered) })
    .where(eq(writeOffs.id, id))
    .returning({ status: writeOffs.status });
  await auditWrite({
    entityType: 'write_offs',
    entityId: id,
    action: 'recovered_after',
    after: { amount: input.amount, totalRecovered },
  });
  return { status: rows[0].status, totalRecovered };
}

// ---------------------------------------------------------------------------
// SP15-T1 — Fin de cycle (US-C-43 → 45, client-lifecycle.md §9)
// ---------------------------------------------------------------------------

/** Clôture du crédit (US-C-43) : solde = 0 exigé, garanties libérées. */
export async function closeContract(
  contractId: string,
  closedBy: string
): Promise<{ status: string }> {
  const db = getDb();
  const balance = await contractBalance(contractId);
  if (balance > 0.001) {
    throw bad(`Clôture impossible : solde restant ${balance} FCFA (US-C-43).`);
  }
  const rows = await db
    .update(contracts)
    .set({ status: 'cloture' })
    .where(eq(contracts.id, contractId))
    .returning({ status: contracts.status });
  // Libère les garanties encore actives (une garantie réalisée le reste).
  await db
    .update(guarantees)
    .set({ status: 'liberee', updatedAt: new Date() })
    .where(
      and(
        eq(guarantees.contractId, contractId),
        sql`${guarantees.status} IN ('constituee', 'en_mise_en_demeure', 'evaluee')`
      )
    );
  await auditWrite({
    entityType: 'contracts',
    entityId: contractId,
    action: 'closed',
    after: { by: closedBy },
  });
  return { status: rows[0].status };
}

/** Clôture de la relation (US-C-44) : purge KYC programmée à 5 ans. */
export async function closeClientRelation(
  clientId: string,
  closedBy: string
): Promise<{ status: string }> {
  const db = getDb();
  const active = await db
    .select({ id: contracts.id })
    .from(contracts)
    .where(
      and(eq(contracts.clientId, clientId), sql`${contracts.status} NOT IN ('cloture', 'radie')`)
    )
    .limit(1);
  if (active[0]) throw bad('Clôture de relation impossible : contrat en cours (US-C-44).');
  const rows = await db
    .update(clients)
    .set({ status: 'cloture', relationshipEnd: new Date(new Date().toISOString().slice(0, 10)) })
    .where(eq(clients.id, clientId))
    .returning({ status: clients.status });
  await auditWrite({
    entityType: 'clients',
    entityId: clientId,
    action: 'closed_relation',
    after: { by: closedBy, purgeKy: '5 ans' },
  });
  return { status: rows[0].status };
}

/** Historique complet d'un client (US-C-45) : contrats, échéances, actions. */
export async function getClientHistory(clientId: string) {
  const db = getDb();
  const client = await db
    .select()
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1)
    .then(r => r[0]);
  if (!client) throw bad('Client inconnu.');
  const contracts_ = await db
    .select({
      id: contracts.id,
      contractNo: contracts.contractNo,
      status: contracts.status,
      amount: contracts.amount,
      issuedAt: contracts.issuedAt,
      maturityDate: contracts.maturityDate,
    })
    .from(contracts)
    .where(eq(contracts.clientId, clientId))
    .orderBy(desc(contracts.createdAt));
  const collections = await db
    .select({
      id: collectionActions.id,
      actionType: collectionActions.actionType,
      result: collectionActions.result,
      executedAt: collectionActions.executedAt,
    })
    .from(collectionActions)
    .innerJoin(arrears, eq(arrears.id, collectionActions.arrearId))
    .innerJoin(contracts, eq(contracts.id, arrears.contractId))
    .where(eq(contracts.clientId, clientId))
    .orderBy(desc(collectionActions.executedAt));
  const offs = await db
    .select({
      id: writeOffs.id,
      amount: writeOffs.amount,
      status: writeOffs.status,
      offBalanceSince: writeOffs.offBalanceSince,
    })
    .from(writeOffs)
    .innerJoin(contracts, eq(contracts.id, writeOffs.contractId))
    .where(eq(contracts.clientId, clientId))
    .orderBy(desc(writeOffs.createdAt));
  return { client, contracts: contracts_, collections, writeOffs: offs };
}

// ---------------------------------------------------------------------------
// US-O-32 — Indicateurs de recouvrement (PAR 30/90, taux, âge moyen)
// ---------------------------------------------------------------------------

/** Encours en capital restant dû, par catégorie d'ancienneté (PAR). */
export async function collectionKpis() {
  const db = getDb();
  // Plus de filtre tenant (ADR-007) : le scopage est assuré par la RLS
  // structure sur `contracts` / `installments` (migration 0057). `c.tenant_id`
  // n'existe plus — le filtrer ferait échouer la requête.
  const rows = await db.execute<{ bucket: string; amount: string }>(sql`
    SELECT CASE
        WHEN i.due_date < CURRENT_DATE - 90 THEN 'par_90'
        WHEN i.due_date < CURRENT_DATE - 30 THEN 'par_30'
        WHEN i.due_date < CURRENT_DATE THEN 'retard'
        ELSE 'sain'
      END AS bucket,
      SUM(i.total - i.paid_amount)::text AS amount
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE c.status NOT IN ('cloture', 'radie')
      AND (i.total - i.paid_amount) > 0
    GROUP BY 1
  `);
  const byBucket: Record<string, number> = { par_90: 0, par_30: 0, retard: 0, sain: 0 };
  for (const r of rows.rows) byBucket[r.bucket] = Number(r.amount);
  const encours = Object.values(byBucket).reduce((s, v) => s + v, 0);
  const par30 = encours > 0 ? roundMoney(((byBucket.par_30 + byBucket.par_90) / encours) * 100) : 0;
  const par90 = encours > 0 ? roundMoney((byBucket.par_90 / encours) * 100) : 0;

  // Âge moyen de l'impayé.
  const ageRows = await db.execute<{ avg: string | null }>(sql`
      SELECT AVG(days_overdue)::text AS avg FROM arrears
    `);
  const avgAge = ageRows.rows[0]?.avg ? Math.round(Number(ageRows.rows[0].avg)) : 0;

  // Taux de recouvrement : remboursements du mois / dû du mois (échéances).
  // `installments` n'a pas de colonne tenant (ADR-007) : le RLS structure
  // filtre les lignes visibles.
  const rec = await db.execute<{ paid: string; due: string }>(sql`
    SELECT
      COALESCE((SELECT SUM(paid_amount)::text FROM installments
        WHERE date_trunc('month', COALESCE(paid_at, now())) = date_trunc('month', now())), '0') AS paid,
      COALESCE((SELECT SUM(total)::text FROM installments
        WHERE date_trunc('month', due_date) = date_trunc('month', now())), '0') AS due
  `);
  const dueMonth = Number(rec.rows[0].due);
  const recoveryRate = dueMonth > 0 ? roundMoney((Number(rec.rows[0].paid) / dueMonth) * 100) : 0;

  return {
    encours,
    par30,
    par90,
    par30_abs: roundMoney(byBucket.par_30 + byBucket.par_90),
    par90_abs: roundMoney(byBucket.par_90),
    avgAgeDays: avgAge,
    recoveryRate,
    targets: { par30: 5, par90: 2 }, // cibles indicatives (collections.md §6)
  };
}
