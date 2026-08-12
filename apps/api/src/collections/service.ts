// Service Recouvrement — Sprint 7–8 (US-O-24/25, US-C-37/38, collections.md §2–3).
// Plan d'escalade (US-C-37) : J+1 SMS, J+3 appel, J+7 lettre, J+14 visite,
// J+21 mobilisation caution, J+30 contentieux — chaque action datée et tracée.
// Le scoring (US-C-38) est INDICATIF : la décision de traitement reste humaine.
import { and, eq, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { arrears, collectionActions, installments, loanSchedules } from '../db/schema.js';

// ---------------------------------------------------------------------------
// US-C-37 — Scan des échéances impayées → alimente la table arrears
// ---------------------------------------------------------------------------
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
}

const ESCALATION_STEPS: { day: number; action: string }[] = [
  { day: 1, action: 'sms' },
  { day: 3, action: 'appel' },
  { day: 7, action: 'lettre' },
  { day: 14, action: 'visite' },
  { day: 21, action: 'mobilisation_caution' },
  { day: 30, action: 'mise_en_demeure' },
];

/**
 * Repère les échéances impayées (due_date < aujourd'hui, statut non payé) et
 * les enregistre dans `arrears` (upsert par échéance). Calcule le plan
 * d'escalade : prochaine action en fonction de l'ancienneté (US-C-37).
 */
export async function scanArrears(): Promise<ArrearRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: installments.id,
      dueDate: installments.dueDate,
      status: installments.status,
      contractId: loanSchedules.contractId,
    })
    .from(installments)
    .innerJoin(loanSchedules, eq(loanSchedules.id, installments.scheduleId))
    .where(
      and(
        sql`${installments.dueDate} < CURRENT_DATE`,
        sql`${installments.status} NOT IN ('payee')`
      )
    );

  const tenantId = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]?.id);

  const result: ArrearRow[] = [];
  for (const row of rows) {
    const daysOverdue = Math.max(
      0,
      Math.floor((Date.now() - new Date(row.dueDate).getTime()) / 86400000)
    );
    const step = [...ESCALATION_STEPS].reverse().find(s => daysOverdue >= s.day) ?? ESCALATION_STEPS[0];
    const nextActionDue = new Date(new Date(row.dueDate).getTime() + step.day * 86400000);
    // Score indicatif : 100 − ancienneté (pénalité), plancher 0 — jamais
    // bloquant, la décision reste humaine (US-C-38).
    const collectionScore = Math.max(0, 100 - daysOverdue * 3);

    const upsert = await db
      .insert(arrears)
      .values({
        tenantId: tenantId ?? '',
        contractId: row.contractId,
        installmentId: row.id,
        dueDate: new Date(row.dueDate),
        daysOverdue,
        status: daysOverdue >= 30 ? 'douteuse' : 'sous_surveillance',
        collectionScore,
        nextAction: step.action,
        nextActionAt: nextActionDue,
        nextActionDue,
      })
      .onConflictDoUpdate({
        target: arrears.installmentId,
        set: {
          daysOverdue,
          status: daysOverdue >= 30 ? 'douteuse' : 'sous_surveillance',
          collectionScore,
          nextAction: step.action,
          nextActionAt: nextActionDue,
          nextActionDue,
          updatedAt: new Date(),
        },
      })
      .returning({ arrearId: arrears.id });

    result.push({
      arrearId: upsert[0].arrearId,
      installmentId: row.id,
      contractId: row.contractId,
      dueDate: new Date(row.dueDate),
      daysOverdue,
      status: daysOverdue >= 30 ? 'douteuse' : 'sous_surveillance',
      nextAction: step.action,
      nextActionDue,
      collectionScore,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// US-O-24 — File des impayés (avec scoring indicatif)
// ---------------------------------------------------------------------------
export async function listArrears(): Promise<ArrearRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      arrearId: arrears.id,
      installmentId: arrears.installmentId,
      contractId: arrears.contractId,
      dueDate: arrears.dueDate,
      daysOverdue: arrears.daysOverdue,
      status: arrears.status,
      nextAction: arrears.nextAction,
      nextActionDue: arrears.nextActionDue,
      collectionScore: arrears.collectionScore,
    })
    .from(arrears)
    .orderBy(sql`days_overdue desc, collection_score asc`);
  return rows.map(r => ({
    ...r,
    dueDate: new Date(r.dueDate),
    nextActionDue: r.nextActionDue ? new Date(r.nextActionDue) : null,
    collectionScore: r.collectionScore ?? null,
  }));
}

// ---------------------------------------------------------------------------
// US-O-25 — Exécuter une relance (résultat tracé)
// ---------------------------------------------------------------------------
export interface CollectionActionInput {
  arrearId: string;
  actionType: 'sms' | 'appel' | 'lettre' | 'visite' | 'mobilisation_caution' | 'mise_en_demeure';
  executedBy: string;
  result?: string;
  channelRef?: string;
}

export async function executeCollectionAction(
  input: CollectionActionInput
): Promise<{ id: string }> {
  const db = getDb();
  const rows = await db
    .insert(collectionActions)
    .values({
      arrearId: input.arrearId,
      actionType: input.actionType,
      executedBy: input.executedBy,
      result: input.result,
      channelRef: input.channelRef,
    })
    .returning({ id: collectionActions.id });
  // Après l'action, la prochaine étape du plan avance (J+n).
  const arrear = await db
    .select({ daysOverdue: arrears.daysOverdue, nextAction: arrears.nextAction })
    .from(arrears)
    .where(eq(arrears.id, input.arrearId))
    .limit(1)
    .then(r => r[0]);
  if (arrear) {
    const idx = ESCALATION_STEPS.findIndex(s => s.action === input.actionType);
    const nextStep = ESCALATION_STEPS[idx + 1];
    if (nextStep) {
      await db
        .update(arrears)
        .set({ nextAction: nextStep.action, updatedAt: new Date() })
        .where(eq(arrears.id, input.arrearId));
    } else {
      await db
        .update(arrears)
        .set({ status: 'compromise', nextAction: null, updatedAt: new Date() })
        .where(eq(arrears.id, input.arrearId));
    }
  }
  await auditWrite({ entityType: 'collection_actions', entityId: rows[0].id, action: 'executed' });
  return { id: rows[0].id };
}
