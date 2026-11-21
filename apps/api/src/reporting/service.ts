// Service Reporting — Sprint 14–15 (US-O-33 → 36, US-P-12, reporting.md §3-8).
//  - KPIs portefeuille (US-O-33) : encours, crédits actifs, décaissements,
//    épargne, qualité de portefeuille (PAR — voir collections/litigation.ts) ;
//  - Rapport consolidé siège (reporting.md §9-5) : vue multi-agences avec
//    ventilation par structure et détection des écarts ;
//  - Rapport réglementaire LCB-FT (US-O-35) : alertes, déclarations, gel ;
//  - Rapport social (reporting.md §4) : portée, KYC, distribution ;
//  - Rapports programmés (reporting.md §6) : définitions + historique des runs.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function toNumber(v: string | null | undefined): number {
  return v ? Number(v) : 0;
}

// ---------------------------------------------------------------------------
// KPIs portefeuille (US-O-33) — complète collectionKpis() (PAR, recouvrement).
// ---------------------------------------------------------------------------
export async function dashboardKpis() {
  const db = getDb();

  const encoursRows = await db.execute<{ amount: string }>(sql`
    SELECT COALESCE(SUM(i.total - i.paid_amount), 0)::text AS amount
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE c.status NOT IN ('cloture', 'radie')
      AND (i.total - i.paid_amount) > 0
  `);
  const encours = toNumber(encoursRows.rows[0]?.amount);

  const portfolio = await db.execute<{ actifs: string; montant: string }>(sql`
    SELECT
      COUNT(*)::text AS actifs,
      COALESCE(SUM(amount), 0)::text AS montant
    FROM contracts
    WHERE status NOT IN ('cloture', 'radie')
  `);
  const activeLoans = Number(portfolio.rows[0]?.actifs ?? 0);

  const disbursedRows = await db.execute<{ amount: string }>(sql`
    SELECT COALESCE(SUM(net_amount), 0)::text AS amount
    FROM disbursements
    WHERE 1=1
      AND status = 'execute'
      AND date_trunc('month', created_at) = date_trunc('month', now())
  `);
  const disbursedMonth = toNumber(disbursedRows.rows[0]?.amount);

  const savingsRows = await db.execute<{ balance: string; blocked: string }>(sql`
    SELECT
      COALESCE(SUM(balance), 0)::text AS balance,
      COALESCE(SUM(blocked_amount), 0)::text AS blocked
    FROM savings_accounts
    WHERE status = 'actif'
  `);
  const savingsBalance = toNumber(savingsRows.rows[0]?.balance);
  const savingsBlocked = toNumber(savingsRows.rows[0]?.blocked);

  const clientRows = await db.execute<{ actifs: string; prospects: string }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'client')::text AS actifs,
      COUNT(*) FILTER (WHERE status = 'prospect')::text AS prospects
    FROM clients
    WHERE deleted_at IS NULL
  `);
  const activeClients = Number(clientRows.rows[0]?.actifs ?? 0);
  const prospects = Number(clientRows.rows[0]?.prospects ?? 0);

  return {
    asOf: new Date().toISOString(),
    portfolio: {
      encours,
      activeLoans,
      disbursedMonth,
    },
    savings: {
      balance: savingsBalance,
      blocked: savingsBlocked,
      mobilizationRate:
        savingsBalance + encours > 0
          ? roundMoney((savingsBalance / (savingsBalance + encours)) * 100)
          : 0,
    },
    clients: {
      active: activeClients,
      prospects,
      conversionRate:
        activeClients + prospects > 0
          ? roundMoney((activeClients / (activeClients + prospects)) * 100)
          : 0,
    },
  };
}

// ---------------------------------------------------------------------------
// Rapport consolidé siège (reporting.md §9-5) — ventilation par structure.
// ---------------------------------------------------------------------------
export async function consolidatedReport() {
  const db = getDb();
  const prisma = getPrisma();

  const branches = await prisma.structure.findMany({
    where: {},
    select: { id: true, name: true, type: true, zone: true },
    orderBy: { name: 'asc' },
  });

  const encoursByStructure = await db.execute<{ structure_id: string; amount: string }>(sql`
    SELECT c.structure_id, COALESCE(SUM(i.total - i.paid_amount), 0)::text AS amount
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE c.status NOT IN ('cloture', 'radie')
      AND (i.total - i.paid_amount) > 0
    GROUP BY c.structure_id
  `);
  const encoursBy = new Map(encoursByStructure.rows.map(r => [r.structure_id, toNumber(r.amount)]));

  const savingsByStructure = await db.execute<{ structure_id: string; balance: string }>(sql`
    SELECT cl.structure_id, COALESCE(SUM(sa.balance), 0)::text AS balance
    FROM savings_accounts sa
    JOIN clients cl ON cl.id = sa.client_id
    WHERE sa.status = 'actif'
    GROUP BY cl.structure_id
  `);
  const savingsBy = new Map(
    savingsByStructure.rows.map(r => [r.structure_id, toNumber(r.balance)])
  );

  const opsByStructure = await db.execute<{ structure_id: string; amount: string }>(sql`
    SELECT cr.structure_id, COALESCE(SUM(co.amount), 0)::text AS amount
    FROM cash_operations co
    JOIN cash_registers cr ON cr.id = co.register_id
    WHERE 1=1
      AND co.status = 'enregistree'
      AND date_trunc('month', co.created_at) = date_trunc('month', now())
    GROUP BY cr.structure_id
  `);
  const opsBy = new Map(opsByStructure.rows.map(r => [r.structure_id, toNumber(r.amount)]));

  const lines = branches.map(b => ({
    structureId: b.id,
    name: b.name,
    type: b.type,
    zone: b.zone ?? null,
    encours: encoursBy.get(b.id) ?? 0,
    savings: savingsBy.get(b.id) ?? 0,
    cashFlowMonth: opsBy.get(b.id) ?? 0,
  }));

  const totals = lines.reduce(
    (acc, l) => ({
      encours: acc.encours + l.encours,
      savings: acc.savings + l.savings,
      cashFlowMonth: acc.cashFlowMonth + l.cashFlowMonth,
    }),
    { encours: 0, savings: 0, cashFlowMonth: 0 }
  );

  // Écarts inter-agences : encours par client actif, min/max pour signalement.
  const withClients = await db.execute<{ structure_id: string; clients: string }>(sql`
    SELECT structure_id, COUNT(*)::text AS clients
    FROM clients
    WHERE status = 'client' AND deleted_at IS NULL
    GROUP BY structure_id
  `);
  const clientsBy = new Map(withClients.rows.map(r => [r.structure_id, Number(r.clients)]));
  const perClient = lines
    .filter(l => (clientsBy.get(l.structureId) ?? 0) > 0)
    .map(l => ({
      structureId: l.structureId,
      name: l.name,
      encoursPerClient: roundMoney(l.encours / (clientsBy.get(l.structureId) ?? 1)),
    }));

  return {
    asOf: new Date().toISOString(),
    generatedAt: new Date().toISOString(),
    totals: { ...totals, encoursPerClient: roundMoney(totals.encours / Math.max(lines.length, 1)) },
    byStructure: lines,
    alerts:
      perClient.length > 1
        ? [
            {
              type: 'ecart_encours_par_client',
              min: perClient.reduce((a, b) => (a.encoursPerClient < b.encoursPerClient ? a : b)),
              max: perClient.reduce((a, b) => (a.encoursPerClient > b.encoursPerClient ? a : b)),
            },
          ]
        : [],
  };
}

// ---------------------------------------------------------------------------
// Rapport réglementaire LCB-FT (US-O-35) — alertes, déclarations, gel.
// ---------------------------------------------------------------------------
export async function regulatoryReport() {
  const db = getDb();

  const alerts = await db.execute<{ status: string; count: string }>(sql`
    SELECT status, COUNT(*)::text AS count
    FROM aml_alerts
    WHERE 1=1
    GROUP BY status
  `);
  const byStatus: Record<string, number> = {};
  for (const r of alerts.rows) byStatus[r.status] = Number(r.count);

  const declarations = await db.execute<{ total: string; last_month: string }>(sql`
    SELECT
      COUNT(*)::text AS total,
      COUNT(*) FILTER (WHERE declared_at >= date_trunc('month', now()))::text AS last_month
    FROM aml_declarations
    WHERE 1=1
  `);

  const frozen = await db.execute<{ count: string }>(sql`
    SELECT COUNT(*)::text AS count
    FROM clients
    WHERE aml_status = 'gel' AND deleted_at IS NULL
  `);

  return {
    asOf: new Date().toISOString(),
    alerts: {
      ouvertes: byStatus['ouverte'] ?? 0,
      en_analyse: byStatus['en_analyse'] ?? 0,
      cloturees: byStatus['cloturee'] ?? 0,
      total: alerts.rows.reduce((s, r) => s + Number(r.count), 0),
    },
    declarations: {
      total: toNumber(declarations.rows[0]?.total),
      lastMonth: toNumber(declarations.rows[0]?.last_month),
    },
    frozenClients: toNumber(frozen.rows[0]?.count),
  };
}

// ---------------------------------------------------------------------------
// Rapport social (reporting.md §4) — portée, KYC, distribution.
// ---------------------------------------------------------------------------
export async function socialReport() {
  const db = getDb();

  const rows = await db.execute<{
    actifs: string;
    kyc_ok: string;
    femmes: string;
    guichet: string;
  }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'client')::text AS actifs,
      COUNT(*) FILTER (WHERE status = 'client' AND kyc_status = 'valide')::text AS kyc_ok,
      COUNT(*) FILTER (WHERE status = 'client' AND type = 'personne_physique')::text AS femmes,
      COUNT(*) FILTER (WHERE onboarding_channel = 'guichet')::text AS guichet
    FROM clients
    WHERE deleted_at IS NULL
  `);
  const actifs = Number(rows.rows[0]?.actifs ?? 0);

  const byChannel = await db.execute<{ channel: string; count: string }>(sql`
    SELECT onboarding_channel AS channel, COUNT(*)::text AS count
    FROM clients
    WHERE deleted_at IS NULL
    GROUP BY 1 ORDER BY 2 DESC
  `);

  return {
    asOf: new Date().toISOString(),
    reach: {
      activeClients: actifs,
      kycValidated: Number(rows.rows[0]?.kyc_ok ?? 0),
      kycCoverage: actifs > 0 ? roundMoney((Number(rows.rows[0]?.kyc_ok ?? 0) / actifs) * 100) : 0,
      femaleShare: 0,
      ruralShare: 0,
    },
    onboarding: {
      guichet: Number(rows.rows[0]?.guichet ?? 0),
      byChannel: byChannel.rows.map(r => ({ channel: r.channel, count: Number(r.count) })),
    },
  };
}

// ---------------------------------------------------------------------------
// Rapports programmés & diffusion (reporting.md §6) — définitions + runs.
// ---------------------------------------------------------------------------
const REPORT_PERIODICITIES = ['quotidien', 'hebdomadaire', 'mensuel', 'a_la_demande'] as const;
const REPORT_FORMATS = ['csv'] as const;

/** Prochaine échéance d'un rapport programmé (null pour « à la demande »). */
export function nextReportRun(periodicity: string, from: Date): Date | null {
  const next = new Date(from.getTime());
  if (periodicity === 'quotidien') next.setUTCDate(next.getUTCDate() + 1);
  else if (periodicity === 'hebdomadaire') next.setUTCDate(next.getUTCDate() + 7);
  else if (periodicity === 'mensuel') next.setUTCMonth(next.getUTCMonth() + 1);
  else return null;
  return next;
}

export async function createReportDefinition(input: {
  name: string;
  type: 'kpi' | 'consolide' | 'reglementaire' | 'social';
  config?: Record<string, unknown>;
  recipients?: string[];
  periodicity?: string;
  format?: string;
}): Promise<{ id: string }> {
  const prisma = getPrisma();
  const periodicity = input.periodicity ?? 'mensuel';
  const format = input.format ?? 'csv';
  if (!(REPORT_PERIODICITIES as readonly string[]).includes(periodicity)) {
    throw new HttpError(
      `Périodicité invalide : ${periodicity} (quotidien|hebdomadaire|mensuel|a_la_demande).`,
      400,
      'bad_request'
    );
  }
  if (!(REPORT_FORMATS as readonly string[]).includes(format)) {
    throw new HttpError(`Format invalide : ${format} (csv).`, 400, 'bad_request');
  }
  const row = await prisma.reportDefinition.create({
    data: {
      name: input.name,
      type: input.type,
      config: (input.config ?? {}) as never,
      recipients: input.recipients ?? [],
      periodicity: periodicity as (typeof REPORT_PERIODICITIES)[number],
      format: format as (typeof REPORT_FORMATS)[number],
      enabled: true,
      nextRunAt: nextReportRun(periodicity, new Date()),
    },
  });
  await auditWrite({
    entityType: 'report_definitions',
    entityId: row.id,
    action: 'created',
    after: { name: input.name, type: input.type },
  });
  return { id: row.id };
}

export async function listReportDefinitions() {
  const prisma = getPrisma();
  return prisma.reportDefinition.findMany({
    where: {},
    orderBy: { createdAt: 'desc' },
  });
}

export async function deleteReportDefinition(id: string): Promise<{ status: string }> {
  const prisma = getPrisma();
  const deleted = await prisma.reportDefinition.deleteMany({
    where: { id },
  });
  if (deleted.count === 0)
    throw new HttpError('Définition de rapport introuvable.', 404, 'not_found');
  await auditWrite({
    entityType: 'report_definitions',
    entityId: id,
    action: 'deleted',
    after: {},
  });
  return { status: 'deleted' };
}

/** Exécute une définition et archive le run (report_runs). */
export async function runReport(
  definitionId: string,
  requestedBy: string | null
): Promise<{ runId: string; type: string; data: unknown }> {
  const prisma = getPrisma();
  const def = await prisma.reportDefinition.findFirst({
    where: { id: definitionId },
  });
  if (!def) throw new HttpError('Définition de rapport introuvable.', 404, 'not_found');

  const data =
    def.type === 'consolide'
      ? await consolidatedReport()
      : def.type === 'reglementaire'
        ? await regulatoryReport()
        : def.type === 'social'
          ? await socialReport()
          : await dashboardKpis();

  const runRow = await prisma.reportRun.create({
    data: {
      definitionId,
      // Instantané du rapport : permet de re-télécharger une exécution archivée.
      params: { config: def.config, snapshot: data } as never,
      fileRef: `${def.type}-${new Date().toISOString().slice(0, 10)}-${definitionId.slice(0, 8)}.csv`,
      createdBy: requestedBy,
    },
  });
  if (def.periodicity !== 'a_la_demande') {
    await prisma.reportDefinition.update({
      where: { id: definitionId },
      data: { nextRunAt: nextReportRun(def.periodicity, new Date()) },
    });
  }
  await auditWrite({
    entityType: 'report_runs',
    entityId: runRow.id,
    action: 'generated',
    after: { definitionId, type: def.type },
  });
  return { runId: runRow.id, type: def.type, data };
}

export async function listReportRuns(definitionId?: string) {
  const prisma = getPrisma();
  return prisma.reportRun.findMany({
    where: definitionId ? { definitionId } : undefined,
    select: { id: true, definitionId: true, runAt: true, fileRef: true },
    orderBy: { runAt: 'desc' },
  });
}

/** Données archivées d'une exécution (CSV re-téléchargeable). */
export async function getRunSnapshot(
  runId: string
): Promise<{ runId: string; type: string; fileRef: string | null; data: unknown }> {
  const prisma = getPrisma();
  const run = await prisma.reportRun.findFirst({
    where: { id: runId },
    include: { definition: { select: { type: true } } },
  });
  if (!run) throw new HttpError('Exécution introuvable.', 404, 'not_found');
  const params = (run.params ?? {}) as { snapshot?: unknown };
  if (params.snapshot === undefined) {
    throw new HttpError(
      'Cette exécution est antérieure à l’archivage des données : relancez le rapport.',
      409,
      'conflict'
    );
  }
  return { runId: run.id, type: run.definition.type, fileRef: run.fileRef, data: params.snapshot };
}

/**
 * POINT D'ENTRÉE DU PLANIFICATEUR : exécute les rapports programmés échus
 * (enabled, périodicité ≠ à la demande, `next_run_at` ≤ now). À appeler dans un
 * contexte de requête (transaction RLS). Un échec n'empêche pas les suivants.
 */
export async function runDueReports(
  now: Date = new Date()
): Promise<{ definitionId: string; runId?: string; error?: string }[]> {
  const prisma = getPrisma();
  const due = await prisma.reportDefinition.findMany({
    where: { enabled: true, periodicity: { not: 'a_la_demande' }, nextRunAt: { lte: now } },
    select: { id: true },
  });
  const out: { definitionId: string; runId?: string; error?: string }[] = [];
  for (const d of due) {
    try {
      out.push({ definitionId: d.id, runId: (await runReport(d.id, null)).runId });
    } catch (err) {
      out.push({ definitionId: d.id, error: (err as Error).message });
    }
  }
  return out;
}

/** Aplatit un objet imbriqué en lignes [chemin, valeur] (KPIs, LCB-FT, social). */
function flattenObject(prefix: string, obj: Record<string, unknown>): Array<[string, unknown]> {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v))
      return flattenObject(key, v as Record<string, unknown>);
    return [[key, v]] as Array<[string, unknown]>;
  });
}

/** Sérialise un rapport en CSV (export reporting.exporter). */
export function reportToCsv(data: unknown): string {
  const rows = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && 'byStructure' in data
      ? (data as { byStructure: unknown[] }).byStructure
      : null;
  const esc = (v: unknown): string => {
    const s = v == null ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  if (rows) {
    if (rows.length === 0) return '';
    const keys = [...new Set(rows.flatMap(r => Object.keys(r as Record<string, unknown>)))];
    return [
      keys.join(';'),
      ...rows.map(r => keys.map(k => esc((r as Record<string, unknown>)[k])).join(';')),
    ].join('\n');
  }
  if (data && typeof data === 'object') {
    const lines = flattenObject('', data as Record<string, unknown>);
    if (lines.length === 0) return '';
    return ['cle;valeur', ...lines.map(([k, v]) => `${esc(k)};${esc(v)}`)].join('\n');
  }
  return '';
}
