// Cycle de vie d'une demande de crédit (D1) : détail, modification d'un
// brouillon, soumission, annulation, réponse aux compléments ; détail d'un
// contrat avec tableau d'amortissement complet ; garanties d'un contrat.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { HttpError } from '../http-errors.js';

import { assertGroupForApplication, recordApplicationEvent } from './events.js';
import { assertClientEligible, assertWithinProductBounds } from './service.js';

type Row = Record<string, unknown>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un identifiant mal formé est un 404 (et non une erreur SQL 500). */
export function assertUuid(id: string, label = 'Ressource'): void {
  if (!UUID_RE.test(id)) throw new HttpError(`${label} introuvable.`, 404, 'not_found');
}

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const numOrNull = (v: unknown): number | null => (v == null ? null : Number(v));
const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

function fullName(first: unknown, last: unknown, legal?: unknown): string | null {
  const n =
    `${typeof first === 'string' ? first : ''} ${typeof last === 'string' ? last : ''}`.trim();
  return n || (legal ? String(legal) : null);
}

/** Statuts depuis lesquels une demande peut encore être annulée. */
export const CANCELLABLE_STATUSES = [
  'brouillon',
  'soumise',
  'en_evaluation',
  'en_comite',
  'complements',
] as const;

// ---------------------------------------------------------------------------
// Liste des demandes (filtrable)
// ---------------------------------------------------------------------------
export async function listApplications(status?: string): Promise<Row[]> {
  const rows = await getDb().execute<Row>(sql`
    SELECT a.id, a.status::text AS status, a.amount_requested AS amount, a.duration,
           a.submitted_at AS "submittedAt", a.created_at AS "createdAt",
           a.client_id AS "clientId", a.product_id AS "productId", a.group_id AS "groupId",
           (c.first_name || ' ' || c.last_name) AS "clientName",
           p.name AS "productName", g.name AS "groupName"
    FROM loan_applications a
    LEFT JOIN clients c ON c.id = a.client_id
    LEFT JOIN products p ON p.id = a.product_id
    LEFT JOIN solidary_groups g ON g.id = a.group_id
    WHERE ${status ? sql`a.status = ${status}::application_status` : sql`true`}
    ORDER BY a.created_at DESC
  `);
  return rows.rows;
}

// ---------------------------------------------------------------------------
// Détail d'une demande
// ---------------------------------------------------------------------------
export async function getApplicationDetail(id: string): Promise<Record<string, unknown>> {
  assertUuid(id, 'Demande');
  const db = getDb();
  const appRows = await db.execute<Row>(sql`
    SELECT a.id, a.status::text AS status, a.amount_requested, a.duration, a.submitted_at,
           a.created_at, a.consent_version, a.consent_at, a.cancelled_reason, a.cancelled_at,
           a.group_id, a.client_id, a.product_id,
           c.first_name, c.last_name, c.legal_name, c.phone, c.kyc_status::text AS kyc_status,
           c.structure_id,
           p.name AS product_name, p.code AS product_code, p.type::text AS product_type,
           g.name AS group_name,
           (SELECT (pp.value ->> 'obligatoire') = 'true' FROM product_parameters pp
             WHERE pp.product_id = a.product_id AND pp.key = 'garantie_obligatoire') AS guarantee_required
    FROM loan_applications a
    JOIN clients c ON c.id = a.client_id
    JOIN products p ON p.id = a.product_id
    LEFT JOIN solidary_groups g ON g.id = a.group_id
    WHERE a.id = ${id}::uuid
  `);
  const a = appRows.rows[0];
  if (!a) throw new HttpError('Demande introuvable.', 404, 'not_found');

  const events = await db.execute<Row>(sql`
    SELECT e.id, e.kind, e.from_status::text AS "fromStatus", e.to_status::text AS "toStatus",
           e.comment, e.payload, e.created_at AS "createdAt", e.actor_id AS "actorId",
           NULLIF(trim(u.first_name || ' ' || u.last_name), '') AS "actorName", u.email AS "actorEmail"
    FROM loan_application_events e
    LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.application_id = ${id}::uuid
    ORDER BY e.created_at ASC, e.id ASC
  `);

  const evaluations = await db.execute<Row>(sql`
    SELECT ev.id, ev.version, ev.monthly_income, ev.monthly_expenses, ev.rnd, ev.debt_ratio,
           ev.capacity, ev.five_c, ev.recommendation, ev.justification, ev.created_at,
           NULLIF(trim(u.first_name || ' ' || u.last_name), '') AS evaluator_name
    FROM loan_evaluations ev
    LEFT JOIN users u ON u.id = ev.evaluator_id
    WHERE ev.application_id = ${id}::uuid
    ORDER BY ev.version DESC
  `);

  const votes = await db.execute<Row>(sql`
    SELECT v.id, v.voter_id, v.vote::text AS vote, v.comment, v.voted_at,
           NULLIF(trim(u.first_name || ' ' || u.last_name), '') AS voter_name, u.email AS voter_email
    FROM committee_votes v
    LEFT JOIN users u ON u.id = v.voter_id
    WHERE v.application_id = ${id}::uuid
    ORDER BY v.voted_at ASC
  `);

  const decisions = await db.execute<Row>(sql`
    SELECT d.id, d.decision, d.decided_at, d.decided_by, d.approved_by, d.otp_verified_at,
           NULLIF(trim(u1.first_name || ' ' || u1.last_name), '') AS decided_by_name,
           NULLIF(trim(u2.first_name || ' ' || u2.last_name), '') AS approved_by_name
    FROM application_decisions d
    LEFT JOIN users u1 ON u1.id = d.decided_by
    LEFT JOIN users u2 ON u2.id = d.approved_by
    WHERE d.application_id = ${id}::uuid
    ORDER BY d.decided_at ASC
  `);

  const contractRows = await db.execute<Row>(sql`
    SELECT id, contract_no, status::text AS status, amount, issued_at, maturity_date
    FROM contracts WHERE application_id = ${id}::uuid LIMIT 1
  `);
  const ct = contractRows.rows[0];

  const disbursements = ct
    ? await db.execute<Row>(sql`
        SELECT id, channel::text AS channel, status::text AS status, gross_amount, fees_total,
               insurance_premium, net_amount, receipt_no, created_at
        FROM disbursements WHERE contract_id = ${String(ct.id)}::uuid ORDER BY created_at ASC
      `)
    : { rows: [] as Row[] };

  const guaranteeRows = await db.execute<Row>(sql`
    SELECT ag.id, 'demande' AS source, ag.type::text AS type, ag.description, ag.valuation,
           CASE WHEN ag.guarantee_id IS NULL THEN 'declaree' ELSE 'constituee' END AS status
    FROM loan_application_guarantees ag WHERE ag.application_id = ${id}::uuid
    UNION ALL
    SELECT g.id, 'contrat' AS source, g.type::text, g.description, g.valuation, g.status::text
    FROM guarantees g
    WHERE g.contract_id = (SELECT id FROM contracts WHERE application_id = ${id}::uuid LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM loan_application_guarantees x WHERE x.guarantee_id = g.id)
  `);

  const pour = votes.rows.filter(v => v.vote === 'pour').length;
  const contre = votes.rows.filter(v => v.vote === 'contre').length;
  const abstention = votes.rows.filter(v => v.vote === 'abstention').length;

  const status = String(a.status);
  const granted = ct != null;
  return {
    application: {
      id: String(a.id),
      status,
      amount: num(a.amount_requested),
      duration: num(a.duration),
      submittedAt: iso(a.submitted_at),
      createdAt: iso(a.created_at),
      consentVersion: a.consent_version == null ? null : String(a.consent_version),
      consentAt: iso(a.consent_at),
      cancelledReason: a.cancelled_reason == null ? null : String(a.cancelled_reason),
      cancelledAt: iso(a.cancelled_at),
      client: {
        id: String(a.client_id),
        name: fullName(a.first_name, a.last_name, a.legal_name),
        phone: a.phone == null ? null : String(a.phone),
        kycStatus: String(a.kyc_status),
        structureId: a.structure_id == null ? null : String(a.structure_id),
      },
      product: {
        id: String(a.product_id),
        name: String(a.product_name),
        code: String(a.product_code),
        type: String(a.product_type),
        guaranteeRequired: a.guarantee_required === true,
      },
      group: a.group_id ? { id: String(a.group_id), name: String(a.group_name ?? '') } : null,
    },
    events: events.rows.map(e => ({
      id: String(e.id),
      kind: String(e.kind),
      fromStatus: e.fromStatus == null ? null : String(e.fromStatus),
      toStatus: e.toStatus == null ? null : String(e.toStatus),
      comment: e.comment == null ? null : String(e.comment),
      payload: e.payload ?? {},
      createdAt: iso(e.createdAt),
      actorId: e.actorId == null ? null : String(e.actorId),
      actorName: (e.actorName ?? e.actorEmail ?? null) as string | null,
    })),
    evaluations: evaluations.rows.map(ev => ({
      id: String(ev.id),
      version: num(ev.version),
      monthlyIncome: num(ev.monthly_income),
      monthlyExpenses: num(ev.monthly_expenses),
      rnd: num(ev.rnd),
      debtRatio: num(ev.debt_ratio),
      capacity: num(ev.capacity),
      fiveC: ev.five_c ?? {},
      recommendation: String(ev.recommendation),
      justification: ev.justification == null ? null : String(ev.justification),
      createdAt: iso(ev.created_at),
      evaluatorName: (ev.evaluator_name ?? null) as string | null,
    })),
    votes: {
      tally: { pour, contre, abstention },
      items: votes.rows.map(v => ({
        id: String(v.id),
        voterId: String(v.voter_id),
        voterName: (v.voter_name ?? v.voter_email ?? null) as string | null,
        vote: String(v.vote),
        comment: v.comment == null ? null : String(v.comment),
        votedAt: iso(v.voted_at),
      })),
    },
    decisions: decisions.rows.map(d => ({
      id: String(d.id),
      decision: String(d.decision),
      decidedAt: iso(d.decided_at),
      decidedBy: String(d.decided_by),
      decidedByName: (d.decided_by_name ?? null) as string | null,
      approvedBy: d.approved_by == null ? null : String(d.approved_by),
      approvedByName: (d.approved_by_name ?? null) as string | null,
    })),
    guarantees: guaranteeRows.rows.map(g => ({
      id: String(g.id),
      source: String(g.source),
      type: String(g.type),
      description: g.description == null ? null : String(g.description),
      valuation: num(g.valuation),
      status: String(g.status),
    })),
    contract: ct
      ? {
          id: String(ct.id),
          contractNo: String(ct.contract_no),
          status: String(ct.status),
          amount: num(ct.amount),
          issuedAt: iso(ct.issued_at),
          maturityDate: iso(ct.maturity_date),
          disbursements: disbursements.rows.map(d => ({
            id: String(d.id),
            channel: String(d.channel),
            status: String(d.status),
            grossAmount: num(d.gross_amount),
            feesTotal: num(d.fees_total),
            insurancePremium: num(d.insurance_premium),
            netAmount: num(d.net_amount),
            receiptNo: d.receipt_no == null ? null : String(d.receipt_no),
            createdAt: iso(d.created_at),
          })),
        }
      : null,
    // Actions possibles selon le statut seul — les permissions sont vérifiées à part.
    available: {
      edit: status === 'brouillon',
      submit: status === 'brouillon',
      cancel: (CANCELLABLE_STATUSES as readonly string[]).includes(status),
      evaluate: status === 'soumise' || status === 'en_evaluation',
      vote: status === 'en_evaluation' || status === 'en_comite',
      decide: ['soumise', 'en_evaluation', 'en_comite'].includes(status),
      respondComplements: status === 'complements',
      addGuarantee: !['refusee', 'annulee'].includes(status) && !granted,
      grant: status === 'approuvee' && !granted,
      disburse:
        granted &&
        String(ct?.status) === 'actif' &&
        !disbursements.rows.some(d => d.status === 'execute' || d.status === 'en_attente'),
    },
  };
}

// ---------------------------------------------------------------------------
// Modification d'un brouillon
// ---------------------------------------------------------------------------
export interface UpdateDraftInput {
  productId?: string;
  amount?: number;
  duration?: number;
  groupId?: string | null;
}

async function loadApplicationRow(id: string): Promise<Row> {
  assertUuid(id, 'Demande');
  const r = await getDb().execute<Row>(sql`
    SELECT id, client_id, product_id, group_id, amount_requested, duration, status::text AS status
    FROM loan_applications WHERE id = ${id}::uuid
  `);
  const row = r.rows[0];
  if (!row) throw new HttpError('Demande introuvable.', 404, 'not_found');
  return row;
}

export async function updateDraft(
  id: string,
  patch: UpdateDraftInput
): Promise<{ id: string; status: string }> {
  const cur = await loadApplicationRow(id);
  if (cur.status !== 'brouillon') {
    throw new HttpError(
      `Seul un brouillon est modifiable (statut « ${String(cur.status)} »).`,
      409,
      'invalid_status'
    );
  }
  const productId = patch.productId ?? String(cur.product_id);
  const amount = patch.amount ?? num(cur.amount_requested);
  const duration = patch.duration ?? num(cur.duration);
  const groupId =
    patch.groupId === undefined ? (cur.group_id ? String(cur.group_id) : null) : patch.groupId;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new HttpError('Montant invalide.', 400, 'bad_request');
  }
  if (!Number.isInteger(duration) || duration <= 0) {
    throw new HttpError('Durée invalide (mois, entier positif).', 400, 'bad_request');
  }
  const { productStatus } = await assertGroupForApplication({
    productId,
    clientId: String(cur.client_id),
    groupId,
  });
  if (productStatus !== 'actif') {
    throw new HttpError("Ce produit n'est pas actif.", 422, 'product_inactive');
  }
  await assertWithinProductBounds(productId, amount, duration);
  await getDb().execute(sql`
    UPDATE loan_applications
       SET product_id = ${productId}::uuid, amount_requested = ${amount}, duration = ${duration},
           group_id = ${groupId}::uuid, updated_at = now(), updated_by = app_current_user()
     WHERE id = ${id}::uuid
  `);
  await recordApplicationEvent({
    applicationId: id,
    kind: 'modifiee',
    payload: { productId, amount, duration, groupId },
  });
  await auditWrite({ entityType: 'loan_applications', entityId: id, action: 'updated' });
  return { id, status: 'brouillon' };
}

// ---------------------------------------------------------------------------
// Soumission d'un brouillon : brouillon → soumise
// ---------------------------------------------------------------------------
export async function submitDraft(
  id: string,
  consentVersion = 'v1'
): Promise<{ id: string; status: string }> {
  const cur = await loadApplicationRow(id);
  if (cur.status !== 'brouillon') {
    throw new HttpError(
      `Seul un brouillon peut être soumis (statut « ${String(cur.status)} »).`,
      409,
      'invalid_status'
    );
  }
  await assertGroupForApplication({
    productId: String(cur.product_id),
    clientId: String(cur.client_id),
    groupId: cur.group_id ? String(cur.group_id) : null,
  });
  await assertWithinProductBounds(
    String(cur.product_id),
    num(cur.amount_requested),
    num(cur.duration)
  );
  await assertClientEligible(String(cur.client_id));
  await getDb().execute(sql`
    UPDATE loan_applications
       SET status = 'soumise', submitted_at = now(), consent_version = ${consentVersion},
           consent_at = now(), updated_at = now(), updated_by = app_current_user()
     WHERE id = ${id}::uuid
  `);
  await recordApplicationEvent({
    applicationId: id,
    kind: 'soumise',
    fromStatus: 'brouillon',
    toStatus: 'soumise',
  });
  await auditWrite({ entityType: 'loan_applications', entityId: id, action: 'submitted' });
  return { id, status: 'soumise' };
}

// ---------------------------------------------------------------------------
// Annulation motivée : → annulee
// ---------------------------------------------------------------------------
export async function cancelApplication(
  id: string,
  reason: string
): Promise<{ id: string; status: string }> {
  const motif = reason.trim();
  if (motif.length < 3) {
    throw new HttpError("Le motif d'annulation est obligatoire.", 400, 'bad_request');
  }
  const cur = await loadApplicationRow(id);
  const from = String(cur.status);
  if (!(CANCELLABLE_STATUSES as readonly string[]).includes(from)) {
    throw new HttpError(
      `Annulation impossible au statut « ${from} » : la demande est ${
        from === 'annulee' ? 'déjà annulée' : 'close ou déjà décidée'
      }.`,
      409,
      'invalid_status'
    );
  }
  await getDb().execute(sql`
    UPDATE loan_applications
       SET status = 'annulee', cancelled_reason = ${motif}, cancelled_at = now(),
           updated_at = now(), updated_by = app_current_user()
     WHERE id = ${id}::uuid
  `);
  await recordApplicationEvent({
    applicationId: id,
    kind: 'annulee',
    fromStatus: from as 'brouillon',
    toStatus: 'annulee',
    comment: motif,
  });
  await auditWrite({
    entityType: 'loan_applications',
    entityId: id,
    action: 'cancelled',
    after: { reason: motif },
  });
  return { id, status: 'annulee' };
}

// ---------------------------------------------------------------------------
// Réponse aux compléments : complements → en_evaluation
// ---------------------------------------------------------------------------
export interface ComplementPiece {
  name: string;
  ref?: string;
}

export async function respondToComplements(
  id: string,
  input: { comment?: string; pieces?: ComplementPiece[] }
): Promise<{ id: string; status: string }> {
  const comment = (input.comment ?? '').trim();
  const pieces = input.pieces ?? [];
  if (comment.length === 0 && pieces.length === 0) {
    throw new HttpError('Joignez un commentaire ou au moins une pièce.', 400, 'bad_request');
  }
  const cur = await loadApplicationRow(id);
  if (cur.status !== 'complements') {
    throw new HttpError(
      `Aucun complément n'est attendu (statut « ${String(cur.status)} »).`,
      409,
      'invalid_status'
    );
  }
  await getDb().execute(sql`
    UPDATE loan_applications SET status = 'en_evaluation', updated_at = now(),
           updated_by = app_current_user()
     WHERE id = ${id}::uuid
  `);
  await recordApplicationEvent({
    applicationId: id,
    kind: 'complements_fournis',
    fromStatus: 'complements',
    toStatus: 'en_evaluation',
    comment: comment || null,
    payload: { pieces },
  });
  await auditWrite({
    entityType: 'loan_applications',
    entityId: id,
    action: 'complements.provided',
  });
  return { id, status: 'en_evaluation' };
}

// ---------------------------------------------------------------------------
// Détail d'un contrat + tableau d'amortissement complet
// ---------------------------------------------------------------------------
export async function getContractDetail(id: string): Promise<Record<string, unknown>> {
  assertUuid(id, 'Contrat');
  const db = getDb();
  const cRows = await db.execute<Row>(sql`
    SELECT c.id, c.contract_no, c.status::text AS status, c.amount, c.currency, c.interest_rate,
           c.issued_at, c.maturity_date, c.application_id, c.structure_id, c.client_id,
           c.params_snapshot,
           cl.first_name, cl.last_name, cl.legal_name, p.name AS product_name, p.code AS product_code
    FROM contracts c
    JOIN clients cl ON cl.id = c.client_id
    JOIN products p ON p.id = c.product_id
    WHERE c.id = ${id}::uuid
  `);
  const c = cRows.rows[0];
  if (!c) throw new HttpError('Contrat introuvable.', 404, 'not_found');

  const inst = await db.execute<Row>(sql`
    SELECT i.id, i.due_date, i.principal, i.interest, i.fees, i.total, i.status::text AS status,
           i.paid_amount, i.paid_at, i.grace_until, s.id AS schedule_id,
           s.type::text AS schedule_type, s.generated_at,
           (i.due_date < CURRENT_DATE AND i.status NOT IN ('payee', 'suspendue')) AS overdue
    FROM installments i
    JOIN loan_schedules s ON s.id = i.schedule_id
    WHERE s.contract_id = ${id}::uuid
    ORDER BY s.generated_at ASC, i.due_date ASC, i.created_at ASC
  `);

  let n = 0;
  let lastSchedule = '';
  const schedule = inst.rows.map(i => {
    if (String(i.schedule_id) !== lastSchedule) {
      lastSchedule = String(i.schedule_id);
      n = 0;
    }
    n += 1;
    const total = num(i.total);
    const paid = num(i.paid_amount);
    const principal = num(i.principal);
    const interest = num(i.interest);
    const fees = num(i.fees);
    const remaining = Math.max(0, Math.round((total - paid) * 100) / 100);
    const paidShare = total > 0 ? Math.min(1, paid / total) : 0;
    return {
      id: String(i.id),
      n,
      scheduleId: String(i.schedule_id),
      scheduleType: String(i.schedule_type),
      dueDate: iso(i.due_date)?.slice(0, 10) ?? '',
      principal,
      interest,
      fees,
      total,
      paidAmount: paid,
      remaining,
      // Capital restant dû de l'échéance (même proportionnalité que le devis d'anticipation).
      principalRemaining: Math.round(principal * (1 - paidShare) * 100) / 100,
      status: String(i.status),
      overdue: i.overdue === true,
      paidAt: iso(i.paid_at),
      graceUntil: iso(i.grace_until)?.slice(0, 10) ?? null,
    };
  });

  const active = schedule.filter(s => s.status !== 'suspendue');
  const sum = (k: 'principal' | 'interest' | 'fees' | 'total' | 'paidAmount' | 'remaining') =>
    Math.round(active.reduce((t, s) => t + s[k], 0) * 100) / 100;
  const totals = {
    principal: sum('principal'),
    interest: sum('interest'),
    fees: sum('fees'),
    total: sum('total'),
    paid: sum('paidAmount'),
    remaining: sum('remaining'),
    outstandingPrincipal:
      Math.round(active.reduce((t, s) => t + s.principalRemaining, 0) * 100) / 100,
    installments: schedule.length,
    paidCount: schedule.filter(s => s.status === 'payee').length,
    overdueCount: schedule.filter(s => s.overdue).length,
    suspendedCount: schedule.filter(s => s.status === 'suspendue').length,
  };

  // Requêtes séquentielles : une transaction = un client pg (pas de requêtes concurrentes).
  const disb = await db.execute<Row>(sql`
    SELECT id, channel::text AS channel, status::text AS status, gross_amount, fees_total,
           insurance_premium, net_amount, receipt_no, created_at
    FROM disbursements WHERE contract_id = ${id}::uuid ORDER BY created_at ASC`);
  const reps = await db.execute<Row>(sql`
    SELECT id, amount, channel::text AS channel, late_interest, receipt_ref, created_at
    FROM repayments WHERE contract_id = ${id}::uuid ORDER BY created_at DESC LIMIT 100`);
  const gar = await db.execute<Row>(sql`
    SELECT id, type::text AS type, description, valuation, status::text AS status, created_at
    FROM guarantees WHERE contract_id = ${id}::uuid ORDER BY created_at ASC`);
  const resch = await db.execute<Row>(sql`
    SELECT id, down_payment, counter, status::text AS status, created_at
    FROM reschedulings WHERE contract_id = ${id}::uuid ORDER BY created_at DESC`);

  return {
    contract: {
      id: String(c.id),
      contractNo: String(c.contract_no),
      status: String(c.status),
      amount: num(c.amount),
      currency: String(c.currency),
      interestRate: numOrNull(c.interest_rate),
      issuedAt: iso(c.issued_at)?.slice(0, 10) ?? null,
      maturityDate: iso(c.maturity_date)?.slice(0, 10) ?? null,
      applicationId: c.application_id == null ? null : String(c.application_id),
      structureId: String(c.structure_id),
      clientId: String(c.client_id),
      clientName: fullName(c.first_name, c.last_name, c.legal_name),
      productName: String(c.product_name),
      productCode: String(c.product_code),
    },
    schedule,
    totals,
    disbursements: disb.rows.map(d => ({
      id: String(d.id),
      channel: String(d.channel),
      status: String(d.status),
      grossAmount: num(d.gross_amount),
      feesTotal: num(d.fees_total),
      insurancePremium: num(d.insurance_premium),
      netAmount: num(d.net_amount),
      receiptNo: d.receipt_no == null ? null : String(d.receipt_no),
      createdAt: iso(d.created_at),
    })),
    repayments: reps.rows.map(r => ({
      id: String(r.id),
      amount: num(r.amount),
      channel: String(r.channel),
      lateInterest: num(r.late_interest),
      receiptRef: r.receipt_ref == null ? null : String(r.receipt_ref),
      createdAt: iso(r.created_at),
    })),
    guarantees: gar.rows.map(g => ({
      id: String(g.id),
      type: String(g.type),
      description: g.description == null ? null : String(g.description),
      valuation: num(g.valuation),
      status: String(g.status),
      createdAt: iso(g.created_at),
    })),
    reschedulings: resch.rows.map(r => ({
      id: String(r.id),
      downPayment: num(r.down_payment),
      counter: num(r.counter),
      status: String(r.status),
      createdAt: iso(r.created_at),
    })),
  };
}

export async function listContractGuarantees(contractId: string): Promise<Row[]> {
  assertUuid(contractId, 'Contrat');
  const exists = await getDb().execute(sql`SELECT 1 FROM contracts WHERE id = ${contractId}::uuid`);
  if (exists.rows.length === 0) throw new HttpError('Contrat introuvable.', 404, 'not_found');
  const rows = await getDb().execute<Row>(sql`
    SELECT id, type::text AS type, description, valuation, status::text AS status,
           created_at AS "createdAt"
    FROM guarantees WHERE contract_id = ${contractId}::uuid ORDER BY created_at ASC
  `);
  return rows.rows.map(g => ({ ...g, valuation: num(g.valuation) }));
}
