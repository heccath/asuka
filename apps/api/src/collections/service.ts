// Service Recouvrement — Sprint 7–8 (US-O-24/25, US-C-37/38) ; D3 (plan-finalisation).
// Tout passe par getDb() (Drizzle) : dans une requête HTTP la RLS structure s'applique
// (un chargé d'agence ne voit que son agence) ; hors requête (planificateur), aucune
// structure n'est posée et le scan couvre l'ensemble du portefeuille.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { HttpError } from '../http-errors.js';
import { getRuleValue } from '../rules/rules.service.js';

export interface ArrearRow {
  arrearId: string;
  installmentId: string;
  contractId: string;
  dueDate: Date;
  daysOverdue: number;
  status: string;
  nextAction: string | null;
  nextActionDue: Date | null;
  collectionScore: number | null;
  // Enrichissements (D3) — champs ajoutés, contrat existant inchangé.
  contractNo?: string | null;
  clientId?: string | null;
  clientName?: string | null;
  structureId?: string | null;
  structureName?: string | null;
  amountDue?: number;
}

/** Plan d'escalade J+1 … J+30 (collections.md §3). */
export const ESCALATION_STEPS: { day: number; action: string }[] = [
  { day: 1, action: 'sms' },
  { day: 3, action: 'appel' },
  { day: 7, action: 'lettre' },
  { day: 14, action: 'visite' },
  { day: 21, action: 'mobilisation_caution' },
  { day: 30, action: 'mise_en_demeure' },
];

export interface ScanStats {
  created: number;
  updated: number;
  regularised: number;
  total: number;
}

function stepsValues(steps: { day: number; action: string }[]) {
  return sql.join(
    steps.map(s => sql`(${s.day}::int, ${s.action}::text)`),
    sql`, `
  );
}

/**
 * Scan des impayés, idempotent : une ligne `arrears` par échéance échue non soldée
 * (contrats radiés/clôturés et échéances suspendues exclus). La prochaine action est la
 * première étape du plan non encore exécutée ; un second passage le même jour ne change
 * rien. Les impayés dont l'échéance est soldée (ou suspendue) passent en « regularise ».
 */
export async function runArrearsScan(): Promise<ScanStats> {
  const db = getDb();
  // D7 (phase 5) : plan d'escalade branché sur la règle `recouvrement.escalade`
  // (portée globale — le scan traite tout le portefeuille en un seul passage ;
  // une portée par agence/produit exigerait de résoudre la règle PAR échéance,
  // hors budget de ce branchement). `ESCALATION_STEPS` reste le défaut du
  // catalogue (rules/catalog.ts) tant qu'aucune règle active n'est configurée.
  const escalade = await getRuleValue('recouvrement.escalade');
  const STEPS_VALUES = stepsValues(escalade.etapes.map(e => ({ day: e.jour, action: e.action })));
  const upserted = await db.execute<{ inserted: boolean }>(sql`
    WITH due AS (
      SELECT i.id AS installment_id, ls.contract_id, i.due_date,
             (CURRENT_DATE - i.due_date)::int AS days
        FROM installments i
        JOIN loan_schedules ls ON ls.id = i.schedule_id
        JOIN contracts c ON c.id = ls.contract_id
       WHERE i.status NOT IN ('payee', 'suspendue')
         AND (i.total - i.paid_amount) > 0.001
         AND i.due_date < CURRENT_DATE
         AND c.status NOT IN ('radie', 'cloture')
         AND c.deleted_at IS NULL
    ), steps(day, action) AS (VALUES ${STEPS_VALUES}),
    plan AS (
      SELECT d.*, nx.day AS step_day, nx.action AS step_action
        FROM due d
        LEFT JOIN LATERAL (
          SELECT s.day, s.action FROM steps s
           WHERE NOT EXISTS (
             SELECT 1 FROM collection_actions ca
               JOIN arrears a ON a.id = ca.arrear_id
              WHERE a.installment_id = d.installment_id
                AND ca.action_type::text = s.action)
           ORDER BY s.day LIMIT 1
        ) nx ON true
    )
    INSERT INTO arrears (contract_id, installment_id, due_date, days_overdue, status,
                         collection_score, next_action, next_action_at, next_action_due)
    SELECT contract_id, installment_id, due_date, days,
           CASE WHEN days >= 30 THEN 'douteuse' ELSE 'sous_surveillance' END::arrear_status,
           GREATEST(0, 100 - days * 3),
           step_action,
           CASE WHEN step_day IS NULL THEN NULL ELSE due_date + step_day END,
           CASE WHEN step_day IS NULL THEN NULL ELSE due_date + step_day END
      FROM plan
    ON CONFLICT (installment_id) DO UPDATE SET
      days_overdue = EXCLUDED.days_overdue,
      status = CASE WHEN arrears.status = 'compromise' THEN arrears.status
                    ELSE EXCLUDED.status END,
      collection_score = EXCLUDED.collection_score,
      next_action = EXCLUDED.next_action,
      next_action_at = EXCLUDED.next_action_at,
      next_action_due = EXCLUDED.next_action_due,
      updated_at = now()
    WHERE (arrears.days_overdue, arrears.status, arrears.next_action, arrears.next_action_due)
          IS DISTINCT FROM
          (EXCLUDED.days_overdue,
           CASE WHEN arrears.status = 'compromise' THEN arrears.status ELSE EXCLUDED.status END,
           EXCLUDED.next_action, EXCLUDED.next_action_due)
    RETURNING (xmax = 0) AS inserted
  `);
  const regul = await db.execute(sql`
    UPDATE arrears a SET status = 'regularise', next_action = NULL, next_action_due = NULL,
                         next_action_at = NULL, updated_at = now()
     WHERE a.status <> 'regularise'
       AND EXISTS (
         SELECT 1 FROM installments i
          WHERE i.id = a.installment_id
            AND (i.status IN ('payee', 'suspendue') OR (i.total - i.paid_amount) <= 0.001))
  `);
  const created = upserted.rows.filter(r => r.inserted).length;
  const total = await db.execute<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM arrears WHERE status <> 'regularise'`
  );
  return {
    created,
    updated: upserted.rows.length - created,
    regularised: regul.rowCount ?? 0,
    total: total.rows[0]?.n ?? 0,
  };
}

/** Contrat HTTP historique de POST /collections/scan : rend la file après scan. */
export async function scanArrears(): Promise<ArrearRow[]> {
  await runArrearsScan();
  return listArrears({ includeRegularised: false });
}

export interface ArrearFilters {
  minDays?: number;
  maxDays?: number;
  structureId?: string;
  includeRegularised?: boolean;
  limit?: number;
  offset?: number;
}

// Phase 9 (fin-F3) : avant cette phase, aucune limite — un SELECT complet
// quel que soit le nombre d'impayés.
const ARREARS_DEFAULT_LIMIT = 200;
const ARREARS_MAX_LIMIT = 500;

interface ArrearSql extends Record<string, unknown> {
  arrear_id: string;
  installment_id: string;
  contract_id: string;
  due_date: string | Date;
  days_overdue: number;
  status: string;
  next_action: string | null;
  next_action_due: string | Date | null;
  collection_score: number | null;
  contract_no: string | null;
  client_id: string | null;
  client_name: string | null;
  structure_id: string | null;
  structure_name: string | null;
  amount_due: string | null;
}

export async function listArrears(filters: ArrearFilters = {}): Promise<ArrearRow[]> {
  const db = getDb();
  const where = [sql`true`];
  if (!filters.includeRegularised) where.push(sql`a.status <> 'regularise'`);
  if (filters.minDays != null) where.push(sql`a.days_overdue >= ${filters.minDays}`);
  if (filters.maxDays != null) where.push(sql`a.days_overdue <= ${filters.maxDays}`);
  if (filters.structureId) where.push(sql`c.structure_id = ${filters.structureId}::uuid`);
  const limit = Math.min(
    filters.limit && filters.limit > 0 ? filters.limit : ARREARS_DEFAULT_LIMIT,
    ARREARS_MAX_LIMIT
  );
  const offset = filters.offset && filters.offset > 0 ? filters.offset : 0;
  const rows = await db.execute<ArrearSql>(sql`
    SELECT a.id AS arrear_id, a.installment_id, a.contract_id, a.due_date, a.days_overdue,
           a.status::text AS status, a.next_action, a.next_action_due, a.collection_score,
           c.contract_no, c.client_id,
           COALESCE(NULLIF(trim(coalesce(cl.first_name, '') || ' ' || coalesce(cl.last_name, '')), ''),
                    cl.legal_name) AS client_name,
           c.structure_id, s.name AS structure_name,
           (i.total - i.paid_amount)::text AS amount_due
      FROM arrears a
      JOIN contracts c ON c.id = a.contract_id
      JOIN installments i ON i.id = a.installment_id
      LEFT JOIN clients cl ON cl.id = c.client_id
      LEFT JOIN structures s ON s.id = c.structure_id
     WHERE ${sql.join(where, sql` AND `)}
     ORDER BY a.days_overdue DESC, a.collection_score ASC NULLS LAST, a.id
     LIMIT ${limit} OFFSET ${offset}
  `);
  return rows.rows.map(r => ({
    arrearId: r.arrear_id,
    installmentId: r.installment_id,
    contractId: r.contract_id,
    dueDate: new Date(r.due_date),
    daysOverdue: r.days_overdue,
    status: r.status,
    nextAction: r.next_action,
    nextActionDue: r.next_action_due ? new Date(r.next_action_due) : null,
    collectionScore: r.collection_score ?? null,
    contractNo: r.contract_no,
    clientId: r.client_id,
    clientName: r.client_name,
    structureId: r.structure_id,
    structureName: r.structure_name,
    amountDue: Number(r.amount_due ?? 0),
  }));
}

export interface CollectionActionInput {
  arrearId: string;
  actionType: 'sms' | 'appel' | 'lettre' | 'visite' | 'mobilisation_caution' | 'mise_en_demeure';
  executedBy: string;
  result?: string;
  channelRef?: string;
}

/** Relance (US-O-25) : trace l'action et avance le plan d'escalade. */
export async function executeCollectionAction(
  input: CollectionActionInput
): Promise<{ id: string }> {
  const db = getDb();
  if (!ESCALATION_STEPS.some(s => s.action === input.actionType)) {
    throw new HttpError('actionType invalide.', 400, 'bad_request');
  }
  const arrear = await db.execute<{
    id: string;
    due_date: string | Date;
    status: string;
    next_action: string | null;
  }>(
    sql`SELECT id, due_date, status::text AS status, next_action FROM arrears WHERE id = ${input.arrearId}::uuid`
  );
  if (!arrear.rows[0]) throw new HttpError('Impayé introuvable.', 404, 'not_found');
  // BUG B24 (campagne de recette) : avant ce correctif, une relance pouvait
  // être rejouée sans aucun contrôle après la fin du cycle d'escalade
  // (impayé déjà `compromise`/`regularise`), ou être soumise hors séquence
  // (ex. « lettre » avant « sms »/« appel ») sans que rien ne s'y oppose.
  if (['compromise', 'regularise'].includes(arrear.rows[0].status)) {
    throw new HttpError(
      `Relance impossible : impayé déjà « ${arrear.rows[0].status} ».`,
      409,
      'conflict'
    );
  }
  const created = await db.execute<{ id: string }>(sql`
    INSERT INTO collection_actions (arrear_id, action_type, executed_by, result, channel_ref)
    VALUES (${input.arrearId}::uuid, ${input.actionType}::collection_action_type,
            ${input.executedBy}::uuid, ${input.result ?? null}, ${input.channelRef ?? null})
    RETURNING id`);
  const id = created.rows[0].id;

  const idx = ESCALATION_STEPS.findIndex(s => s.action === input.actionType);
  const nextStep = ESCALATION_STEPS[idx + 1];
  if (nextStep) {
    await db.execute(sql`
      UPDATE arrears SET next_action = ${nextStep.action},
             next_action_due = due_date + ${nextStep.day}::int, updated_at = now()
       WHERE id = ${input.arrearId}::uuid`);
  } else {
    await db.execute(sql`
      UPDATE arrears SET status = 'compromise', next_action = NULL, next_action_due = NULL,
             updated_at = now()
       WHERE id = ${input.arrearId}::uuid`);
  }
  await auditWrite({ entityType: 'collection_actions', entityId: id, action: 'executed' });
  return { id };
}

/** Historique des relances d'un impayé. */
export async function listCollectionActions(arrearId: string) {
  const rows = await getDb().execute<Record<string, unknown>>(sql`
    SELECT ca.id, ca.action_type AS "actionType", ca.result, ca.channel_ref AS "channelRef",
           ca.executed_at AS "executedAt", ca.executed_by AS "executedBy",
           trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS "executedByName"
      FROM collection_actions ca
      LEFT JOIN users u ON u.id = ca.executed_by
     WHERE ca.arrear_id = ${arrearId}::uuid
     ORDER BY ca.executed_at DESC`);
  return rows.rows;
}
