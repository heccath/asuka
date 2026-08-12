// Service Reporting — Sprint 14–15 (US-O-33 → 36, US-P-12, reporting.md §3-8).
//  - KPIs portefeuille (US-O-33) : encours, crédits actifs, décaissements,
//    épargne, qualité de portefeuille (PAR — voir collections/litigation.ts) ;
//  - Rapport consolidé siège (reporting.md §9-5) : vue multi-agences avec
//    ventilation par structure et détection des écarts ;
//  - Rapport réglementaire LCB-FT (US-O-35) : alertes, déclarations, gel ;
//  - Rapport social (reporting.md §4) : portée, KYC, distribution ;
//  - Rapports programmés (reporting.md §6) : définitions + historique des runs.
import { and, desc, eq, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { reportDefinitions, reportRuns, structures } from '../db/schema.js';

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

async function currentTenantId(): Promise<string> {
  const db = getDb();
  const rows = await db
    .execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
    .then(r => r.rows[0]);
  if (!rows?.id) throw new Error('Tenant requis (app_require_tenant).');
  return rows.id;
}

function toNumber(v: string | null | undefined): number {
  return v ? Number(v) : 0;
}

// ---------------------------------------------------------------------------
// KPIs portefeuille (US-O-33) — complète collectionKpis() (PAR, recouvrement).
// ---------------------------------------------------------------------------
export async function dashboardKpis() {
  const db = getDb();
  const tenantId = await currentTenantId();

  const encoursRows = await db.execute<{ amount: string }>(sql`
    SELECT COALESCE(SUM(i.total - i.paid_amount), 0)::text AS amount
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE c.tenant_id = ${tenantId} AND c.status NOT IN ('cloture', 'radie')
      AND (i.total - i.paid_amount) > 0
  `);
  const encours = toNumber(encoursRows.rows[0]?.amount);

  const portfolio = await db.execute<{ actifs: string; montant: string }>(sql`
    SELECT
      COUNT(*)::text AS actifs,
      COALESCE(SUM(amount), 0)::text AS montant
    FROM contracts
    WHERE tenant_id = ${tenantId} AND status NOT IN ('cloture', 'radie')
  `);
  const activeLoans = Number(portfolio.rows[0]?.actifs ?? 0);

  const disbursedRows = await db.execute<{ amount: string }>(sql`
    SELECT COALESCE(SUM(net_amount), 0)::text AS amount
    FROM disbursements
    WHERE tenant_id = ${tenantId}
      AND status = 'execute'
      AND date_trunc('month', created_at) = date_trunc('month', now())
  `);
  const disbursedMonth = toNumber(disbursedRows.rows[0]?.amount);

  const savingsRows = await db.execute<{ balance: string; blocked: string }>(sql`
    SELECT
      COALESCE(SUM(balance), 0)::text AS balance,
      COALESCE(SUM(blocked_amount), 0)::text AS blocked
    FROM savings_accounts
    WHERE tenant_id = ${tenantId} AND status = 'actif'
  `);
  const savingsBalance = toNumber(savingsRows.rows[0]?.balance);
  const savingsBlocked = toNumber(savingsRows.rows[0]?.blocked);

  const clientRows = await db.execute<{ actifs: string; prospects: string }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'client')::text AS actifs,
      COUNT(*) FILTER (WHERE status = 'prospect')::text AS prospects
    FROM clients
    WHERE tenant_id = ${tenantId} AND deleted_at IS NULL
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
  const tenantId = await currentTenantId();

  const branches = await db
    .select({
      id: structures.id,
      name: structures.name,
      type: structures.type,
      zone: structures.zone,
    })
    .from(structures)
    .where(eq(structures.tenantId, tenantId))
    .orderBy(structures.name);

  const encoursByStructure = await db.execute<{ structure_id: string; amount: string }>(sql`
    SELECT c.structure_id, COALESCE(SUM(i.total - i.paid_amount), 0)::text AS amount
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE c.tenant_id = ${tenantId} AND c.status NOT IN ('cloture', 'radie')
      AND (i.total - i.paid_amount) > 0
    GROUP BY c.structure_id
  `);
  const encoursBy = new Map(
    encoursByStructure.rows.map(r => [r.structure_id, toNumber(r.amount)])
  );

  const savingsByStructure = await db.execute<{ structure_id: string; balance: string }>(sql`
    SELECT cl.structure_id, COALESCE(SUM(sa.balance), 0)::text AS balance
    FROM savings_accounts sa
    JOIN clients cl ON cl.id = sa.client_id
    WHERE sa.tenant_id = ${tenantId} AND sa.status = 'actif'
    GROUP BY cl.structure_id
  `);
  const savingsBy = new Map(
    savingsByStructure.rows.map(r => [r.structure_id, toNumber(r.balance)])
  );

  const opsByStructure = await db.execute<{ structure_id: string; amount: string }>(sql`
    SELECT cr.structure_id, COALESCE(SUM(co.amount), 0)::text AS amount
    FROM cash_operations co
    JOIN cash_registers cr ON cr.id = co.register_id
    WHERE co.tenant_id = ${tenantId}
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
    WHERE tenant_id = ${tenantId} AND status = 'client' AND deleted_at IS NULL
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
  const tenantId = await currentTenantId();

  const alerts = await db.execute<{ status: string; count: string }>(sql`
    SELECT status, COUNT(*)::text AS count
    FROM aml_alerts
    WHERE tenant_id = ${tenantId}
    GROUP BY status
  `);
  const byStatus: Record<string, number> = {};
  for (const r of alerts.rows) byStatus[r.status] = Number(r.count);

  const declarations = await db.execute<{ total: string; last_month: string }>(sql`
    SELECT
      COUNT(*)::text AS total,
      COUNT(*) FILTER (WHERE declared_at >= date_trunc('month', now()))::text AS last_month
    FROM aml_declarations
    WHERE tenant_id = ${tenantId}
  `);

  const frozen = await db.execute<{ count: string }>(sql`
    SELECT COUNT(*)::text AS count
    FROM clients
    WHERE tenant_id = ${tenantId} AND aml_status = 'gel' AND deleted_at IS NULL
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
  const tenantId = await currentTenantId();

  const rows = await db.execute<{ actifs: string; kyc_ok: string; femmes: string; guichet: string }>(sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'client')::text AS actifs,
      COUNT(*) FILTER (WHERE status = 'client' AND kyc_status = 'valide')::text AS kyc_ok,
      COUNT(*) FILTER (WHERE status = 'client' AND type = 'personne_physique')::text AS femmes,
      COUNT(*) FILTER (WHERE onboarding_channel = 'guichet')::text AS guichet
    FROM clients
    WHERE tenant_id = ${tenantId} AND deleted_at IS NULL
  `);
  const actifs = Number(rows.rows[0]?.actifs ?? 0);

  const byChannel = await db.execute<{ channel: string; count: string }>(sql`
    SELECT onboarding_channel AS channel, COUNT(*)::text AS count
    FROM clients
    WHERE tenant_id = ${tenantId} AND deleted_at IS NULL
    GROUP BY 1 ORDER BY 2 DESC
  `);

  return {
    asOf: new Date().toISOString(),
    reach: {
      activeClients: actifs,
      kycValidated: Number(rows.rows[0]?.kyc_ok ?? 0),
      kycCoverage: actifs > 0 ? roundMoney((Number(rows.rows[0]?.kyc_ok ?? 0) / actifs) * 100) : 0,
      // NB : le genre et la ruralité ne sont pas encore saisis (évolution produit
      // prévue — reporting.md §4). Le compteur reste disponible pour la v2.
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

export async function createReportDefinition(input: {
  name: string;
  type: 'kpi' | 'consolide' | 'reglementaire' | 'social';
  config?: Record<string, unknown>;
  recipients?: string[];
  periodicity?: string;
  format?: string;
}): Promise<{ id: string }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const periodicity = input.periodicity ?? 'mensuel';
  const format = input.format ?? 'csv';
  if (!(REPORT_PERIODICITIES as readonly string[]).includes(periodicity)) {
    throw new Error(`Périodicité invalide : ${periodicity} (quotidien|hebdomadaire|mensuel|a_la_demande).`);
  }
  if (!(REPORT_FORMATS as readonly string[]).includes(format)) {
    throw new Error(`Format invalide : ${format} (csv).`);
  }
  const rows = await db
    .insert(reportDefinitions)
    .values({
      tenantId,
      name: input.name,
      type: input.type,
      config: input.config ?? {},
      recipients: input.recipients ?? [],
      periodicity: periodicity as (typeof REPORT_PERIODICITIES)[number],
      format: format as (typeof REPORT_FORMATS)[number],
      nextRunAt: null,
      enabled: true,
    })
    .returning({ id: reportDefinitions.id });
  const id = rows[0].id;
  await auditWrite({
    entityType: 'report_definitions',
    entityId: id,
    action: 'created',
    after: { name: input.name, type: input.type },
  });
  return { id };
}

export async function listReportDefinitions() {
  const db = getDb();
  const tenantId = await currentTenantId();
  return db
    .select()
    .from(reportDefinitions)
    .where(eq(reportDefinitions.tenantId, tenantId))
    .orderBy(desc(reportDefinitions.createdAt));
}

export async function deleteReportDefinition(id: string): Promise<{ status: string }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const deleted = await db
    .delete(reportDefinitions)
    .where(and(eq(reportDefinitions.id, id), eq(reportDefinitions.tenantId, tenantId)))
    .returning({ id: reportDefinitions.id });
  if (!deleted[0]) throw new Error('Définition de rapport introuvable.');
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
  requestedBy: string
): Promise<{ runId: string; type: string; data: unknown }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const defs = await db
    .select()
    .from(reportDefinitions)
    .where(and(eq(reportDefinitions.id, definitionId), eq(reportDefinitions.tenantId, tenantId)))
    .limit(1);
  const def = defs[0];
  if (!def) throw new Error('Définition de rapport introuvable.');

  const data =
    def.type === 'consolide'
      ? await consolidatedReport()
      : def.type === 'reglementaire'
        ? await regulatoryReport()
        : def.type === 'social'
          ? await socialReport()
          : await dashboardKpis();

  const runRows = await db
    .insert(reportRuns)
    .values({
      definitionId,
      params: { config: def.config },
      fileRef: `${def.type}-${new Date().toISOString().slice(0, 10)}-${definitionId.slice(0, 8)}.csv`,
      createdBy: requestedBy,
    })
    .returning({ id: reportRuns.id });
  await auditWrite({
    entityType: 'report_runs',
    entityId: runRows[0].id,
    action: 'generated',
    after: { definitionId, type: def.type },
  });
  return { runId: runRows[0].id, type: def.type, data };
}

export async function listReportRuns(definitionId?: string) {
  const db = getDb();
  const base = db
    .select({
      id: reportRuns.id,
      definitionId: reportRuns.definitionId,
      runAt: reportRuns.runAt,
      fileRef: reportRuns.fileRef,
    })
    .from(reportRuns)
    .orderBy(desc(reportRuns.runAt));
  if (definitionId) {
    return base.where(eq(reportRuns.definitionId, definitionId));
  }
  return base;
}

/** Aplatit un objet imbriqué en lignes [chemin, valeur] (KPIs, LCB-FT, social). */
function flattenObject(prefix: string, obj: Record<string, unknown>): Array<[string, unknown]> {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) return flattenObject(key, v as Record<string, unknown>);
    return [[key, v]] as Array<[string, unknown]>;
  });
}

/** Sérialise un rapport en CSV (export reporting.exporter). */
export function reportToCsv(data: unknown): string {
  // Rapport consolidé : une ligne par structure.
  const rows = Array.isArray(data) ? data : data && typeof data === 'object' && 'byStructure' in data
    ? (data as { byStructure: unknown[] }).byStructure
    : null;
  const esc = (v: unknown): string => {
    const s = v == null ? '' : String(v);
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  if (rows) {
    if (rows.length === 0) return '';
    const keys = [...new Set(rows.flatMap(r => Object.keys(r as Record<string, unknown>)))];
    return [keys.join(';'), ...rows.map(r => keys.map(k => esc((r as Record<string, unknown>)[k])).join(';'))].join('\n');
  }
  // Autres rapports : aplatissement clé/valeur.
  if (data && typeof data === 'object') {
    const lines = flattenObject('', data as Record<string, unknown>);
    if (lines.length === 0) return '';
    return ['cle;valeur', ...lines.map(([k, v]) => `${esc(k)};${esc(v)}`)].join('\n');
  }
  return '';
}
