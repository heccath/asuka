// Service tontines (D4) : cycle complet — constitution, calendrier, cotisations,
// défauts, levées et clôture. Cotisations et levées passent par la caisse et la
// comptabilité (dette 418000 envers les tontiniers).
import { and, asc, eq, sql } from 'drizzle-orm';

import {
  postTontineContributionEntry,
  postTontineLevyEntry,
} from '../accounting/postings-tontines.js';
import { recordCashOperation } from '../cash/service.js';
import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  cashRegisters,
  tontineContributions,
  tontineMembers,
  tontineSessions,
  tontines,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';

type Tontine = typeof tontines.$inferSelect;
type Session = typeof tontineSessions.$inferSelect;

const STEP_DAYS: Record<string, number> = {
  hebdomadaire: 7,
  quinzienne: 15,
  mensuelle: 30,
  trimestrielle: 90,
  annuelle: 365,
};

function money(v: unknown): number {
  return Math.round((Number(v) + Number.EPSILON) * 100) / 100;
}

/** Décale une date ISO `YYYY-MM-DD` de n jours (arithmétique UTC). */
export function shiftDate(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function loadTontine(id: string): Promise<Tontine> {
  const rows = await getDb().select().from(tontines).where(eq(tontines.id, id)).limit(1);
  if (!rows[0]) throw new HttpError('Tontine introuvable.', 404, 'not_found');
  return rows[0];
}

async function loadSession(tontineId: string, sessionNo: number): Promise<Session> {
  const rows = await getDb()
    .select()
    .from(tontineSessions)
    .where(and(eq(tontineSessions.tontineId, tontineId), eq(tontineSessions.sessionNo, sessionNo)))
    .limit(1);
  if (!rows[0]) throw new HttpError('Session introuvable.', 404, 'not_found');
  return rows[0];
}

function assertOpen(t: Tontine): void {
  if (t.status === 'cloture') throw new HttpError('La tontine est clôturée.', 409, 'conflict');
}

/** Client KYC valide, non gelé (LCB-FT), non supprimé. */
async function assertClientEligible(clientId: string): Promise<void> {
  const r = await getDb().execute<{ kyc_status: string; aml_status: string }>(
    sql`SELECT kyc_status, aml_status FROM clients WHERE id = ${clientId}::uuid AND deleted_at IS NULL`
  );
  const row = r.rows[0];
  if (!row) throw new HttpError('Client introuvable.', 404, 'not_found');
  if (row.kyc_status !== 'valide')
    throw new HttpError(
      'KYC non validé : le client ne peut pas rejoindre une tontine.',
      422,
      'eligibility_failed'
    );
  if (row.aml_status === 'gel')
    throw new HttpError('Client gelé (LCB-FT) : adhésion refusée.', 422, 'eligibility_failed');
}

async function loadRegister(
  registerId: unknown
): Promise<{ id: string; type: string; structureId: string | null }> {
  if (typeof registerId !== 'string' || !registerId)
    throw new HttpError('registerId est requis (caisse ouverte du guichet).', 400, 'bad_request');
  const rows = await getDb()
    .select()
    .from(cashRegisters)
    .where(eq(cashRegisters.id, registerId))
    .limit(1);
  if (!rows[0]) throw new HttpError('Caisse inconnue.', 404, 'not_found');
  return { id: rows[0].id, type: rows[0].type, structureId: rows[0].structureId };
}

// --- Lecture ----------------------------------------------------------------
/** Une session de tontine, vue calendrier (toutes tontines confondues). */
export interface TontineCalendarItem {
  sessionId: string;
  tontineId: string;
  tontineName: string;
  sessionNo: number;
  date: string;
  status: string;
  contribution: string;
  potAmount: string | null;
  members: number;
  beneficiary: string | null;
}

/** Sessions dont la date tombe dans la période (inclusive). Bénéficiaire = rang de rotation = n° de session. */
export async function listTontineCalendar(range: {
  from: string;
  to: string;
}): Promise<TontineCalendarItem[]> {
  const rows = await getDb().execute<Record<string, unknown>>(sql`
    SELECT s.id AS "sessionId",
           t.id AS "tontineId",
           t.name AS "tontineName",
           s.session_no AS "sessionNo",
           to_char(s.date, 'YYYY-MM-DD') AS date,
           s.status,
           t.contribution::text AS contribution,
           s.pot_amount::text AS "potAmount",
           (SELECT count(*) FROM tontine_members m WHERE m.tontine_id = t.id)::int AS members,
           (SELECT (c.last_name || ' ' || c.first_name)
              FROM tontine_members m JOIN clients c ON c.id = m.client_id
             WHERE m.tontine_id = t.id AND m.rotation_order = s.session_no
             LIMIT 1) AS beneficiary
    FROM tontine_sessions s
    JOIN tontines t ON t.id = s.tontine_id
    WHERE s.date BETWEEN ${range.from}::date AND ${range.to}::date
    ORDER BY s.date ASC, t.name ASC
  `);
  return rows.rows.map(r => ({
    sessionId: String(r.sessionId),
    tontineId: String(r.tontineId),
    tontineName: String(r.tontineName),
    sessionNo: Number(r.sessionNo),
    date: String(r.date),
    status: String(r.status),
    contribution: String(r.contribution),
    potAmount: r.potAmount == null ? null : String(r.potAmount),
    members: Number(r.members),
    beneficiary: r.beneficiary == null ? null : String(r.beneficiary).trim(),
  }));
}

export async function listTontines(): Promise<Record<string, unknown>[]> {
  const r = await getDb().execute(sql`
    SELECT t.*, (SELECT count(*) FROM tontine_members m WHERE m.tontine_id = t.id)::int AS members,
           (SELECT count(*) FROM tontine_sessions s WHERE s.tontine_id = t.id)::int AS sessions
      FROM tontines t ORDER BY t.created_at DESC`);
  return r.rows.map(row => ({
    id: row.id,
    name: row.name,
    type: row.type,
    periodicity: row.periodicity,
    contribution: row.contribution,
    cycleLength: row.cycle_length,
    management: row.management,
    status: row.status,
    penaltyAmount: row.penalty_amount,
    graceDays: row.grace_days,
    createdAt: row.created_at,
    members: row.members,
    sessions: row.sessions,
  }));
}

export async function getTontineDetail(id: string): Promise<Record<string, unknown>> {
  const db = getDb();
  const tontine = await loadTontine(id);
  const members = await db.execute(sql`
    SELECT m.id, m.client_id, m.rotation_order, m.status,
           COALESCE(c.last_name, '') AS last_name, COALESCE(c.first_name, '') AS first_name,
           COALESCE(c.phone, '') AS phone
      FROM tontine_members m LEFT JOIN clients c ON c.id = m.client_id
     WHERE m.tontine_id = ${id}::uuid ORDER BY m.rotation_order, m.id`);
  const sessions = await db
    .select()
    .from(tontineSessions)
    .where(eq(tontineSessions.tontineId, id))
    .orderBy(asc(tontineSessions.sessionNo));
  const contributions = await db.execute(sql`
    SELECT c.id, c.session_id, c.member_id, c.amount, c.penalty, c.status, c.late,
           c.paid_at, c.default_reason, c.cash_operation_id
      FROM tontine_contributions c JOIN tontine_sessions s ON s.id = c.session_id
     WHERE s.tontine_id = ${id}::uuid`);
  return {
    tontine,
    members: members.rows.map(m => ({
      id: m.id,
      clientId: m.client_id,
      rotationOrder: m.rotation_order,
      status: m.status,
      lastName: m.last_name,
      firstName: m.first_name,
      phone: m.phone,
    })),
    sessions,
    contributions: contributions.rows.map(c => ({
      id: c.id,
      sessionId: c.session_id,
      memberId: c.member_id,
      amount: c.amount,
      penalty: c.penalty,
      status: c.status,
      late: c.late,
      paidAt: c.paid_at,
      defaultReason: c.default_reason,
      cashOperationId: c.cash_operation_id,
    })),
  };
}

// --- Constitution -----------------------------------------------------------
export async function createTontine(
  body: Record<string, unknown>
): Promise<{ id: string; name: string; contribution: number; cycleLength: number }> {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const contribution = Number(body.contribution);
  const cycleLength = Number(body.cycleLength) || 12;
  const penaltyAmount = body.penaltyAmount === undefined ? 0 : Number(body.penaltyAmount);
  const graceDays = body.graceDays === undefined ? 0 : Number(body.graceDays);
  if (!name) throw new HttpError('name est requis.', 400, 'bad_request');
  if (!Number.isFinite(contribution) || contribution <= 0)
    throw new HttpError('contribution doit être un montant positif.', 400, 'bad_request');
  if (!Number.isInteger(cycleLength) || cycleLength < 2 || cycleLength > 60)
    throw new HttpError('cycleLength doit être compris entre 2 et 60.', 400, 'bad_request');
  if (!Number.isFinite(penaltyAmount) || penaltyAmount < 0)
    throw new HttpError('penaltyAmount doit être positif ou nul.', 400, 'bad_request');
  if (!Number.isInteger(graceDays) || graceDays < 0)
    throw new HttpError('graceDays doit être un entier positif ou nul.', 400, 'bad_request');
  const created = await getDb()
    .insert(tontines)
    .values({
      name,
      type: typeof body.type === 'string' ? body.type : 'rotative',
      periodicity: typeof body.periodicity === 'string' ? body.periodicity : 'mensuelle',
      contribution: String(contribution),
      cycleLength,
      management: typeof body.management === 'string' ? body.management : 'imf',
      penaltyAmount: String(penaltyAmount),
      graceDays,
    })
    .returning({ id: tontines.id });
  await auditWrite({
    action: 'tontines.created',
    entityType: 'tontines',
    entityId: created[0].id,
    after: { name, contribution, cycleLength, penaltyAmount, graceDays },
  });
  return { id: created[0].id, name, contribution, cycleLength };
}

export async function addMember(
  tontineId: string,
  clientId: string,
  rotationOrderInput?: number
): Promise<{ id: string; rotationOrder: number }> {
  const db = getDb();
  const tontine = await loadTontine(tontineId);
  assertOpen(tontine);
  if (!clientId) throw new HttpError('clientId est requis.', 400, 'bad_request');
  const levied = await db
    .select({ id: tontineSessions.id })
    .from(tontineSessions)
    .where(and(eq(tontineSessions.tontineId, tontineId), eq(tontineSessions.status, 'cloturee')))
    .limit(1);
  if (levied[0])
    throw new HttpError('Le cycle est entamé : plus d’adhésion possible.', 409, 'conflict');
  await assertClientEligible(clientId);
  const members = await db
    .select()
    .from(tontineMembers)
    .where(eq(tontineMembers.tontineId, tontineId));
  if (members.some(m => m.clientId === clientId))
    throw new HttpError('Ce client est déjà membre de la tontine.', 409, 'conflict');
  if (members.length >= tontine.cycleLength)
    throw new HttpError(
      `Effectif complet : ${tontine.cycleLength} membres pour ce cycle.`,
      409,
      'conflict'
    );
  const used = new Set(members.map(m => m.rotationOrder));
  let order = rotationOrderInput && rotationOrderInput > 0 ? rotationOrderInput : 0;
  if (!order) {
    order = 1;
    while (used.has(order)) order += 1;
  }
  if (used.has(order))
    throw new HttpError(`Le rang de rotation ${order} est déjà attribué.`, 409, 'conflict');
  if (order > tontine.cycleLength)
    throw new HttpError('Le rang de rotation dépasse la longueur du cycle.', 400, 'bad_request');
  const created = await db
    .insert(tontineMembers)
    .values({ tontineId, clientId, rotationOrder: order, status: 'actif' })
    .returning({ id: tontineMembers.id });
  await auditWrite({
    entityType: 'tontine_members',
    entityId: created[0].id,
    action: 'added',
    after: { tontineId, clientId, rotationOrder: order },
  });
  return { id: created[0].id, rotationOrder: order };
}

export async function planSessions(
  tontineId: string,
  startDateInput?: unknown
): Promise<{ sessions: number; startDate: string }> {
  const db = getDb();
  const tontine = await loadTontine(tontineId);
  assertOpen(tontine);
  const existing = await db
    .select({ id: tontineSessions.id })
    .from(tontineSessions)
    .where(eq(tontineSessions.tontineId, tontineId))
    .limit(1);
  if (existing[0])
    throw new HttpError('Les sessions de cette tontine sont déjà planifiées.', 409, 'conflict');
  const members = await db
    .select({ id: tontineMembers.id })
    .from(tontineMembers)
    .where(eq(tontineMembers.tontineId, tontineId));
  if (members.length < 2)
    throw new HttpError(
      'Au moins 2 membres sont requis pour planifier les sessions.',
      409,
      'conflict'
    );
  const total = Number(tontine.cycleLength) || 12;
  const start =
    typeof startDateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(startDateInput)
      ? startDateInput
      : new Date().toISOString().slice(0, 10);
  const days = STEP_DAYS[tontine.periodicity] ?? 30;
  await db.insert(tontineSessions).values(
    Array.from({ length: total }, (_, i) => ({
      tontineId,
      sessionNo: i + 1,
      date: new Date(`${shiftDate(start, days * i)}T00:00:00Z`),
      status: 'planifiee',
    }))
  );
  await auditWrite({
    entityType: 'tontines',
    entityId: tontineId,
    action: 'sessions_planned',
    after: { sessions: total, startDate: start, periodicity: tontine.periodicity },
  });
  return { sessions: total, startDate: start };
}

// --- Cotisations ------------------------------------------------------------
async function resolveSession(tontineId: string, sessionNo?: number): Promise<Session> {
  if (sessionNo) return loadSession(tontineId, sessionNo);
  const rows = await getDb()
    .select()
    .from(tontineSessions)
    .where(eq(tontineSessions.tontineId, tontineId))
    .orderBy(asc(tontineSessions.sessionNo));
  if (rows.length === 0)
    throw new HttpError('Les sessions ne sont pas planifiées.', 409, 'conflict');
  const current = rows.find(s => s.status !== 'cloturee');
  if (!current)
    throw new HttpError('Toutes les sessions de cette tontine sont clôturées.', 400, 'bad_request');
  return current;
}

async function loadActiveMember(tontineId: string, memberId: string) {
  const rows = await getDb()
    .select()
    .from(tontineMembers)
    .where(and(eq(tontineMembers.id, memberId), eq(tontineMembers.tontineId, tontineId)))
    .limit(1);
  if (!rows[0]) throw new HttpError('Membre introuvable dans cette tontine.', 404, 'not_found');
  if (rows[0].status !== 'actif')
    throw new HttpError('Ce membre n’est plus actif.', 409, 'conflict');
  return rows[0];
}

export interface ContributeInput {
  tontineId: string;
  memberId: string;
  sessionNo?: number;
  registerId: unknown;
  userId: string;
  penalty?: number;
  otpCode?: string;
  counterpartUser?: string;
}

export async function contribute(
  input: ContributeInput
): Promise<{ id: string; amount: number; penalty: number; late: boolean; sessionNo: number }> {
  const db = getDb();
  if (!input.memberId) throw new HttpError('memberId est requis.', 400, 'bad_request');
  const tontine = await loadTontine(input.tontineId);
  assertOpen(tontine);
  const member = await loadActiveMember(input.tontineId, input.memberId);
  const session = await resolveSession(input.tontineId, input.sessionNo);
  if (session.status === 'cloturee')
    throw new HttpError('La session est déjà levée : cotisation impossible.', 409, 'conflict');
  const existing = await db
    .select()
    .from(tontineContributions)
    .where(
      and(
        eq(tontineContributions.sessionId, session.id),
        eq(tontineContributions.memberId, member.id)
      )
    )
    .limit(1);
  if (existing[0] && existing[0].status === 'payee')
    throw new HttpError('Ce membre a déjà cotisé pour cette session.', 409, 'conflict');

  const dueDate = shiftDate(
    new Date(session.date).toISOString().slice(0, 10),
    Number(tontine.graceDays)
  );
  const late = new Date().toISOString().slice(0, 10) > dueDate;
  const penalty =
    input.penalty !== undefined && Number.isFinite(input.penalty) && input.penalty >= 0
      ? money(input.penalty)
      : late
        ? money(tontine.penaltyAmount)
        : 0;
  const base = money(tontine.contribution);
  const register = await loadRegister(input.registerId);

  const op = await recordCashOperation({
    registerId: register.id,
    type: 'encaissement',
    category: 'tontine',
    amount: money(base + penalty),
    clientId: member.clientId,
    requestedBy: input.userId,
    otpCode: input.otpCode,
    counterpartUser: input.counterpartUser,
    postAccounting: false,
  });
  if (op.requiresSecondValidation)
    throw new HttpError(
      'Montant au-delà du plafond de la caisse : double validation requise (otpCode et counterpartUser).',
      409,
      'conflict'
    );

  const values = {
    amount: String(money(base + penalty)),
    penalty: String(penalty),
    status: 'payee',
    late,
    paidAt: new Date(),
    cashOperationId: op.id,
    defaultReason: null,
    createdBy: input.userId,
  };
  let id: string;
  if (existing[0]) {
    await db
      .update(tontineContributions)
      .set(values)
      .where(eq(tontineContributions.id, existing[0].id));
    id = existing[0].id;
  } else {
    const ins = await db
      .insert(tontineContributions)
      .values({ sessionId: session.id, memberId: member.id, ...values })
      .returning({ id: tontineContributions.id });
    id = ins[0].id;
  }
  await postTontineContributionEntry({
    contributionId: id,
    amount: base,
    penalty,
    registerType: register.type,
    structureId: register.structureId,
    createdBy: input.userId,
    entryDate: new Date(),
  });
  await auditWrite({
    action: 'tontines.contribution',
    entityType: 'tontine_contributions',
    entityId: id,
    after: { memberId: member.id, sessionNo: session.sessionNo, amount: base + penalty, late },
  });
  return { id, amount: money(base + penalty), penalty, late, sessionNo: session.sessionNo };
}

export async function recordDefault(input: {
  tontineId: string;
  sessionNo: number;
  memberId: string;
  reason: string;
  userId: string;
}): Promise<{ id: string }> {
  const db = getDb();
  const reason = input.reason.trim();
  if (!reason) throw new HttpError('Le motif du défaut est requis.', 400, 'bad_request');
  const tontine = await loadTontine(input.tontineId);
  assertOpen(tontine);
  const member = await loadActiveMember(input.tontineId, input.memberId);
  const session = await loadSession(input.tontineId, input.sessionNo);
  if (session.status === 'cloturee')
    throw new HttpError('La session est déjà levée.', 409, 'conflict');
  const existing = await db
    .select()
    .from(tontineContributions)
    .where(
      and(
        eq(tontineContributions.sessionId, session.id),
        eq(tontineContributions.memberId, member.id)
      )
    )
    .limit(1);
  if (existing[0])
    throw new HttpError(
      existing[0].status === 'payee'
        ? 'Ce membre a déjà cotisé pour cette session.'
        : 'Le défaut est déjà enregistré.',
      409,
      'conflict'
    );
  const ins = await db
    .insert(tontineContributions)
    .values({
      sessionId: session.id,
      memberId: member.id,
      amount: String(money(tontine.contribution)),
      status: 'defaut',
      defaultReason: reason,
      createdBy: input.userId,
    })
    .returning({ id: tontineContributions.id });
  await auditWrite({
    action: 'tontines.contribution_default',
    entityType: 'tontine_contributions',
    entityId: ins[0].id,
    after: { memberId: member.id, sessionNo: session.sessionNo, reason },
  });
  return { id: ins[0].id };
}

// --- Levée ------------------------------------------------------------------
export async function levy(input: {
  tontineId: string;
  sessionNo: number;
  registerId: unknown;
  userId: string;
  winnerId?: string;
  note?: string;
  otpCode?: string;
  counterpartUser?: string;
}): Promise<{ id: string; status: string; pot: number; winnerId: string }> {
  const db = getDb();
  const tontine = await loadTontine(input.tontineId);
  assertOpen(tontine);
  const session = await loadSession(input.tontineId, input.sessionNo);
  if (session.status === 'cloturee')
    throw new HttpError('Cette session est déjà levée.', 409, 'conflict');
  const all = await db
    .select()
    .from(tontineSessions)
    .where(eq(tontineSessions.tontineId, input.tontineId));
  if (all.some(s => s.sessionNo < session.sessionNo && s.status !== 'cloturee'))
    throw new HttpError('Les sessions précédentes doivent être levées d’abord.', 409, 'conflict');

  const members = await db
    .select()
    .from(tontineMembers)
    .where(and(eq(tontineMembers.tontineId, input.tontineId), eq(tontineMembers.status, 'actif')));
  const winner = members.find(m => m.rotationOrder === session.sessionNo);
  if (!winner)
    throw new HttpError(
      `Aucun bénéficiaire au rang ${session.sessionNo} : complétez l’ordre de rotation.`,
      409,
      'conflict'
    );
  if (input.winnerId && input.winnerId !== winner.id)
    throw new HttpError(
      'Le bénéficiaire doit suivre l’ordre de rotation de la session.',
      400,
      'bad_request'
    );

  const contribs = await db
    .select()
    .from(tontineContributions)
    .where(eq(tontineContributions.sessionId, session.id));
  const byMember = new Map(contribs.map(c => [c.memberId, c]));
  const missing = members.filter(m => !byMember.has(m.id));
  if (missing.length > 0)
    throw new HttpError(
      `${missing.length} cotisation(s) manquante(s) : encaissez-les ou tracez le défaut avant la levée.`,
      409,
      'conflict'
    );
  const pot = money(
    contribs
      .filter(c => c.status === 'payee')
      .reduce((s, c) => s + Number(c.amount) - Number(c.penalty), 0)
  );
  if (pot <= 0)
    throw new HttpError('Aucune cotisation encaissée : levée impossible.', 409, 'conflict');

  const register = await loadRegister(input.registerId);
  const op = await recordCashOperation({
    registerId: register.id,
    type: 'decaissement',
    category: 'tontine',
    amount: pot,
    clientId: winner.clientId,
    requestedBy: input.userId,
    otpCode: input.otpCode,
    counterpartUser: input.counterpartUser,
    postAccounting: false,
  });
  if (op.requiresSecondValidation)
    throw new HttpError(
      'Montant au-delà du plafond de la caisse : double validation requise (otpCode et counterpartUser).',
      409,
      'conflict'
    );
  await postTontineLevyEntry({
    sessionId: session.id,
    amount: pot,
    registerType: register.type,
    structureId: register.structureId,
    createdBy: input.userId,
    entryDate: new Date(),
  });
  await db
    .update(tontineSessions)
    .set({
      status: 'cloturee',
      potAmount: String(pot),
      winnerId: winner.id,
      levyCashOperationId: op.id,
      leviedAt: new Date(),
      leviedBy: input.userId,
      levyNote: input.note?.trim() || null,
    })
    .where(eq(tontineSessions.id, session.id));
  await auditWrite({
    action: 'tontines.levy_closed',
    entityType: 'tontine_sessions',
    entityId: session.id,
    before: { status: session.status },
    after: {
      status: 'cloturee',
      pot,
      winnerId: winner.id,
      defaults: contribs.filter(c => c.status === 'defaut').length,
    },
  });
  return { id: session.id, status: 'cloturee', pot, winnerId: winner.id };
}

// --- Clôture de cycle -------------------------------------------------------
export async function closeCycle(tontineId: string): Promise<{ id: string; status: string }> {
  const db = getDb();
  const tontine = await loadTontine(tontineId);
  assertOpen(tontine);
  const sessions = await db
    .select()
    .from(tontineSessions)
    .where(eq(tontineSessions.tontineId, tontineId));
  if (sessions.length === 0)
    throw new HttpError('Aucune session planifiée : rien à clôturer.', 409, 'conflict');
  const open = sessions.filter(s => s.status !== 'cloturee').length;
  if (open > 0)
    throw new HttpError(
      `${open} session(s) non levée(s) : clôture du cycle impossible.`,
      409,
      'conflict'
    );
  await db
    .update(tontines)
    .set({ status: 'cloture', closedAt: new Date() })
    .where(eq(tontines.id, tontineId));
  await auditWrite({
    action: 'tontines.cycle_closed',
    entityType: 'tontines',
    entityId: tontineId,
    before: { status: tontine.status },
    after: { status: 'cloture' },
  });
  return { id: tontineId, status: 'cloture' };
}
