// Service Recouvrement — Sprint 7–8 (US-O-24/25, US-C-37/38).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.

import { auditWrite } from '../db/audit.js';
import { getPrisma } from '../db/context.js';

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

export async function scanArrears(): Promise<ArrearRow[]> {
  const prisma = getPrisma();

  const installments = await prisma.installment.findMany({
    where: { status: { not: 'payee' } },
    select: { id: true, dueDate: true, status: true, schedule: { select: { contractId: true } } },
  });

  const result: ArrearRow[] = [];
  for (const row of installments) {
    if (!row.dueDate || row.dueDate >= new Date()) continue;
    const daysOverdue = Math.max(
      0,
      Math.floor((Date.now() - new Date(row.dueDate).getTime()) / 86400000)
    );
    const step =
      [...ESCALATION_STEPS].reverse().find(s => daysOverdue >= s.day) ?? ESCALATION_STEPS[0];
    const nextActionDue = new Date(new Date(row.dueDate).getTime() + step.day * 86400000);
    const collectionScore = Math.max(0, 100 - daysOverdue * 3);

    const upsert = await prisma.arrear.upsert({
      where: { installmentId: row.id },
      create: {
        contractId: row.schedule.contractId,
        installmentId: row.id,
        dueDate: new Date(row.dueDate),
        daysOverdue,
        status: daysOverdue >= 30 ? 'douteuse' : 'sous_surveillance',
        collectionScore,
        nextAction: step.action,
        nextActionAt: nextActionDue,
        nextActionDue,
      },
      update: {
        daysOverdue,
        status: daysOverdue >= 30 ? 'douteuse' : 'sous_surveillance',
        collectionScore,
        nextAction: step.action,
        nextActionAt: nextActionDue,
        nextActionDue,
        updatedAt: new Date(),
      },
      select: { id: true },
    });
    result.push({
      arrearId: upsert.id,
      installmentId: row.id,
      contractId: row.schedule.contractId,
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

export async function listArrears(): Promise<ArrearRow[]> {
  const prisma = getPrisma();
  const rows = await prisma.arrear.findMany({
    orderBy: [{ daysOverdue: 'desc' }, { collectionScore: 'asc' }],
  });
  return rows.map(r => ({
    arrearId: r.id,
    installmentId: r.installmentId,
    contractId: r.contractId,
    dueDate: new Date(r.dueDate),
    daysOverdue: r.daysOverdue,
    status: r.status,
    nextAction: r.nextAction,
    nextActionDue: r.nextActionDue ? new Date(r.nextActionDue) : null,
    collectionScore: r.collectionScore ?? null,
  }));
}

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
  const prisma = getPrisma();
  const created = await prisma.collectionAction.create({
    data: {
      arrearId: input.arrearId,
      actionType: input.actionType,
      executedBy: input.executedBy,
      result: input.result,
      channelRef: input.channelRef,
    },
    select: { id: true },
  });
  const arrear = await prisma.arrear.findFirst({
    where: { id: input.arrearId },
    select: { nextAction: true },
  });
  if (arrear) {
    const idx = ESCALATION_STEPS.findIndex(s => s.action === input.actionType);
    const nextStep = ESCALATION_STEPS[idx + 1];
    if (nextStep)
      await prisma.arrear.update({
        where: { id: input.arrearId },
        data: { nextAction: nextStep.action, updatedAt: new Date() },
      });
    else
      await prisma.arrear.update({
        where: { id: input.arrearId },
        data: { status: 'compromise', nextAction: null, updatedAt: new Date() },
      });
  }
  await auditWrite({ entityType: 'collection_actions', entityId: created.id, action: 'executed' });
  return { id: created.id };
}
