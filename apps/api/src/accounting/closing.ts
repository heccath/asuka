// Service Clôtures & Provisions — Sprint 12–13 (US-O-19/20/22/23).
// Règles clés (accounting.md §6, §7, §8.5 — collections.md §5) :
//  - Clôture mensuelle « souple » : la période est verrouillée par défaut
//    ('cloturee') ; une réouverture contrôlée par le chef comptable est
//    possible ('rouverte' + motif tracé) puis la re-clôture est obligatoire ;
//  - Clôture annuelle : les 12 mois doivent être clôturés, les à-nouveaux sont
//    postés au journal 'a_nouveaux' (une pièce par exercice) et la période
//    annuelle passe en 'verrouillee' (lecture seule, irréversible) ;
//  - Immobilisations (US-O-22) : amortissement mensuel automatique (linéaire
//    ou dégressif UEMOA : ×1,5 ≤4 ans, ×2 5-6 ans, ×2,5 >6 ans), cessions
//    avec résultat de cession ;
//  - Provisions (US-O-23) : calcul mensuel par catégorie de risque (saine 1 %,
//    sous surveillance 10 %, douteuse 50 %, compromise 100 %), validation avec
//    dotation/reprise comptabilisée, ajustement justifié obligatoirement.
import { and, eq, lte, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  accountingPeriods,
  assetDepreciations,
  chartAccounts,
  fixedAssets,
  journalEntries,
  journalLines,
  provisions,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';

import { currentTenantId, postEntry, resolveAccountId, type PostingLine } from './service.js';

// ---------------------------------------------------------------------------
// Comptes SYSCOHADA du sprint (le seed 0006 les provisionne pour tout tenant)
// ---------------------------------------------------------------------------
const CLOSING_ACCOUNTS = {
  amortissementsIncorp: '281000', // Amortissements des immobilisations incorporelles
  amortissementsCorp: '283000', // Amortissements des immobilisations corporelles
  depreciationClients: '491000', // Dépréciation des comptes clients
  attente: '471000', // Comptes d'attente / transitoires
  dotationsAmortissements: '681000', // Dotations aux amortissements
  dotationsProvisions: '691000', // Dotations aux provisions (créances)
  reprisesAmortissements: '781000', // Reprises sur amortissements
  reprisesProvisions: '791000', // Reprises sur provisions
  resultatNet: '108000', // Résultat net
  reportANouveau: '107000', // Report à nouveau
  chargesExceptionnelles: '671000', // Charges exceptionnelles (perte de cession)
  produitsExceptionnels: '771000', // Produits exceptionnels (gain de cession)
} as const;

// Taux de provision par catégorie de risque (collections.md §5, ajustables).
type ProvisionCategoryKey = 'saine' | 'sous_surveillance' | 'douteuse' | 'compromise';

const PROVISION_RATES: Record<ProvisionCategoryKey, number> = {
  saine: 0.01,
  sous_surveillance: 0.1,
  douteuse: 0.5,
  compromise: 1,
};

// Coefficient d'amortissement dégressif (pratique UEMOA, durée en mois).
function degressiveCoefficient(usefulLifeMonths: number): number {
  if (usefulLifeMonths <= 48) return 1.5; // ≤ 4 ans
  if (usefulLifeMonths <= 72) return 2; // 5-6 ans
  return 2.5; // > 6 ans
}

function roundMoney(v: number): number {
  return Math.round((v + Number.EPSILON) * 100) / 100;
}

function firstOfMonth(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

async function currentStructureId(): Promise<string | null> {
  const db = getDb();
  const rows = await db
    .execute<{ id: string | null }>(sql`SELECT app_current_structure()::text AS id`)
    .then(r => r.rows[0]);
  return rows?.id ?? null;
}

/**
 * UUID déterministe à partir d'une chaîne (source_id des écritures
 * automatiques du sprint : journal_entries.source_id est un UUID).
 * Utilise un hash FNV-1a de 128 bits pour rester sans dépendance crypto.
 */
function stableUuid(seed: string): string {
  const fnv1a = (buf: Uint8Array): bigint => {
    let h = 0xcbf29ce484222325n;
    for (const b of buf) {
      h ^= BigInt(b);
      h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
    }
    return h;
  };
  const buf = new TextEncoder().encode(seed);
  const a = fnv1a(buf);
  const b = fnv1a(new Uint8Array([...buf, 0xff, 0x00, 0x5c, 0x3a]));
  const hex = (a.toString(16) + b.toString(16)).padStart(32, '0').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

// ---------------------------------------------------------------------------
// SP12-T1 — Clôture mensuelle souple + réouverture contrôlée (US-O-19)
// ---------------------------------------------------------------------------

/** Liste des périodes (mensuelles + annuelles). */
export async function listPeriods() {
  const db = getDb();
  return db
    .select()
    .from(accountingPeriods)
    .orderBy(sql`year desc, month desc nulls first`);
}

/**
 * Clôture mensuelle (US-O-19) : les provisions du mois doivent être validées
 * (US-O-23), puis la période passe en 'cloturee'. Idempotente.
 */
export async function closePeriod(
  year: number,
  month: number,
  closedBy: string
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const periodDate = firstOfMonth(year, month);

  const pending = await db
    .select({ id: provisions.id, status: provisions.status, validatedBy: provisions.validatedBy })
    .from(provisions)
    .where(eq(provisions.period, periodDate))
    .limit(1);
  if (
    pending[0] &&
    pending[0].status !== 'validee' &&
    !(pending[0].status === 'ajustee' && pending[0].validatedBy)
  ) {
    throw new HttpError(
      'Provisions du mois non validées : validez-les avant la clôture (US-O-19/23).',
      409,
      'conflict'
    );
  }
  // Clôture séquentielle : le mois précédent doit être clôturé (accounting.md §6).
  if (month > 1) {
    const prev = await db
      .select({ status: accountingPeriods.status })
      .from(accountingPeriods)
      .where(
        and(
          eq(accountingPeriods.tenantId, tenantId),
          eq(accountingPeriods.year, year),
          eq(accountingPeriods.month, month - 1)
        )
      )
      .limit(1);
    if (!prev[0] || !['cloturee', 'rouverte', 'verrouillee'].includes(prev[0].status)) {
      throw new HttpError(
        `Clôture du mois ${month}/${year} impossible : le mois ${month - 1} n'est pas clôturé (US-O-19).`,
        409,
        'conflict'
      );
    }
  }

  const rows = await db
    .insert(accountingPeriods)
    .values({ tenantId, year, month, status: 'cloturee', closedBy, closedAt: new Date() })
    .onConflictDoUpdate({
      target: [accountingPeriods.tenantId, accountingPeriods.year, accountingPeriods.month],
      set: { status: 'cloturee', closedBy, closedAt: new Date() },
    })
    .returning({ id: accountingPeriods.id, status: accountingPeriods.status });
  await auditWrite({
    entityType: 'accounting_periods',
    entityId: rows[0].id,
    action: 'closed.month',
    after: { year, month },
  });
  return { id: rows[0].id, status: rows[0].status };
}

/**
 * Réouverture contrôlée (US-O-19, accounting.md §8.5) : chef comptable, motif
 * obligatoire, période 'cloturee' → 'rouverte'. Refusée sur période verrouillée.
 */
export async function reopenPeriod(
  periodId: string,
  reason: string,
  reopenedBy: string
): Promise<{ id: string; status: string }> {
  const db = getDb();
  if (!reason || reason.trim().length < 3) {
    throw new HttpError(
      'Motif de réouverture obligatoire (min. 3 caractères) — US-O-19.',
      400,
      'bad_request'
    );
  }
  const rows = await db
    .update(accountingPeriods)
    .set({ status: 'rouverte', reopenReason: reason.trim(), reopenedBy, closedAt: null })
    .where(and(eq(accountingPeriods.id, periodId), eq(accountingPeriods.status, 'cloturee')))
    .returning({ id: accountingPeriods.id, status: accountingPeriods.status });
  if (!rows[0]) {
    throw new HttpError(
      'Réouverture impossible : période inconnue, non clôturée ou verrouillée (US-O-19).',
      409,
      'conflict'
    );
  }
  await auditWrite({
    entityType: 'accounting_periods',
    entityId: periodId,
    action: 'reopened',
    after: { reason: reason.trim() },
  });
  return { id: rows[0].id, status: rows[0].status };
}

// ---------------------------------------------------------------------------
// SP12-T2 — Clôture annuelle + à-nouveaux (US-O-20)
// ---------------------------------------------------------------------------

/**
 * Soldes des comptes de bilan (classes 1-5) cumulés à une date : une ligne par
 * compte avec solde ≠ 0, en D (débiteur) ou C (créditeur).
 */
async function balanceSheetBalances(asOf: string) {
  const db = getDb();
  const rows = await db
    .select({
      code: chartAccounts.code,
      class: chartAccounts.class,
      debit: sql<string>`COALESCE(SUM(journal_lines.debit), 0)::text`,
      credit: sql<string>`COALESCE(SUM(journal_lines.credit), 0)::text`,
    })
    .from(journalLines)
    .innerJoin(chartAccounts, eq(chartAccounts.id, journalLines.accountId))
    .innerJoin(journalEntries, eq(journalEntries.id, journalLines.entryId))
    .where(
      and(lte(journalEntries.entryDate, new Date(asOf)), sql`chart_accounts.class BETWEEN 1 AND 5`)
    )
    .groupBy(chartAccounts.code, chartAccounts.class);
  return rows
    .map(r => {
      const solde = roundMoney(Number(r.debit) - Number(r.credit));
      return { code: r.code, class: Number(r.class), solde };
    })
    .filter(r => Math.abs(r.solde) > 0.001);
}

/**
 * Clôture annuelle (US-O-20) : exige les 12 mois clôturés, poste les
 * à-nouveaux (reprise des soldes de bilan + affectation du résultat au report
 * à nouveau) et verrouille la période annuelle (year, month NULL).
 */
export async function closeYear(year: number, closedBy: string): Promise<{ status: string }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const structureId = await currentStructureId();

  for (let m = 1; m <= 12; m++) {
    const period = await db
      .select({ status: accountingPeriods.status })
      .from(accountingPeriods)
      .where(
        and(
          eq(accountingPeriods.year, year),
          eq(accountingPeriods.month, m),
          eq(accountingPeriods.tenantId, tenantId)
        )
      )
      .limit(1);
    if (period[0]?.status !== 'cloturee' && period[0]?.status !== 'rouverte') {
      throw new HttpError(
        `Clôture annuelle impossible : mois ${m}/${year} non clôturé (US-O-20).`,
        409,
        'conflict'
      );
    }
  }

  const balances = await balanceSheetBalances(`${year}-12-31`);
  const lines: PostingLine[] = [];
  for (const b of balances) {
    if (b.code === CLOSING_ACCOUNTS.resultatNet || b.code === CLOSING_ACCOUNTS.reportANouveau) {
      continue; // résultat traité ci-dessous
    }
    lines.push({
      accountCode: b.code,
      debit: b.solde > 0 ? Math.abs(b.solde) : undefined,
      credit: b.solde < 0 ? Math.abs(b.solde) : undefined,
      structureId,
    });
  }
  // Détermination du résultat : la reprise des comptes de bilan est équilibrée
  // par UNE ligne sur 108000 (résultat net) du sens opposé à l'écart — c'est le
  // mécanisme comptable d'arrêté des comptes (l'écart du bilan EST le résultat).
  const debitSum = roundMoney(lines.reduce((s, l) => s + (l.debit ?? 0), 0));
  const creditSum = roundMoney(lines.reduce((s, l) => s + (l.credit ?? 0), 0));
  const ecart = roundMoney(debitSum - creditSum);
  if (Math.abs(ecart) > 0.001) {
    lines.push({
      accountCode: CLOSING_ACCOUNTS.resultatNet,
      debit: ecart < 0 ? Math.abs(ecart) : undefined, // excédent créditeur → perte débitée
      credit: ecart > 0 ? ecart : undefined, // excédent débiteur → bénéfice crédité
      structureId,
    });
  }

  const entry = await postEntry({
    journal: 'a_nouveaux',
    entryDate: new Date(`${year + 1}-01-01`), // écriture d'ouverture de l'exercice suivant
    sourceType: 'cloture_annuelle',
    sourceId: stableUuid(`cloture_annuelle_${year}`),
    lines,
    createdBy: closedBy,
  });

  // Période annuelle : l'index partiel uq_accounting_periods_annual (month IS NULL)
  // n'est pas couvert par ON CONFLICT (tenant, year, month) — select puis upsert.
  const existingAnnual = await db
    .select({ id: accountingPeriods.id })
    .from(accountingPeriods)
    .where(
      and(
        eq(accountingPeriods.tenantId, tenantId),
        eq(accountingPeriods.year, year),
        sql`month IS NULL`
      )
    )
    .limit(1);
  const rows = existingAnnual[0]
    ? await db
        .update(accountingPeriods)
        .set({ status: 'verrouillee', closedBy, closedAt: new Date() })
        .where(eq(accountingPeriods.id, existingAnnual[0].id))
        .returning({ id: accountingPeriods.id, status: accountingPeriods.status })
    : await db
        .insert(accountingPeriods)
        .values({
          tenantId,
          year,
          month: null,
          status: 'verrouillee',
          closedBy,
          closedAt: new Date(),
        })
        .returning({ id: accountingPeriods.id, status: accountingPeriods.status });

  // L'exercice suivant s'ouvre.
  await db
    .insert(accountingPeriods)
    .values({ tenantId, year: year + 1, month: 1, status: 'ouverte' })
    .onConflictDoNothing({
      target: [accountingPeriods.tenantId, accountingPeriods.year, accountingPeriods.month],
    });

  await auditWrite({
    entityType: 'accounting_periods',
    entityId: rows[0].id,
    action: 'closed.year',
    after: { year, entryNo: entry.entryNo },
  });
  return { status: rows[0].status };
}

// ---------------------------------------------------------------------------
// SP13-T1 — Immobilisations (US-O-22)
// ---------------------------------------------------------------------------

export interface FixedAssetInput {
  name: string;
  acquisitionValue: number;
  acquisitionDate?: string;
  depreciationMode?: 'lineaire' | 'degressif';
  usefulLifeMonths: number;
  /** Compte d'immobilisation (2xxx) et compte d'amortissement (281/283). */
  chartAccountCode?: string;
  depreciationAccountCode?: string;
}

/** Registre des immobilisations (US-O-22). */
export async function createFixedAsset(input: FixedAssetInput): Promise<{ id: string }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const chartAccountId = await resolveAccountId(input.chartAccountCode ?? '231000');
  const depreciationAccountId = await resolveAccountId(input.depreciationAccountCode ?? '283000');
  const rows = await db
    .insert(fixedAssets)
    .values({
      tenantId,
      name: input.name,
      acquisitionValue: String(input.acquisitionValue),
      acquisitionDate: input.acquisitionDate,
      depreciationMode: input.depreciationMode ?? 'lineaire',
      usefulLife: input.usefulLifeMonths,
      netBookValue: String(input.acquisitionValue),
      chartAccountId,
      depreciationAccountId,
      status: 'en_service',
    })
    .returning({ id: fixedAssets.id });
  await auditWrite({ entityType: 'fixed_assets', entityId: rows[0].id, action: 'created' });
  return { id: rows[0].id };
}

export async function listFixedAssets() {
  const db = getDb();
  return db
    .select({
      id: fixedAssets.id,
      name: fixedAssets.name,
      acquisitionValue: fixedAssets.acquisitionValue,
      acquisitionDate: fixedAssets.acquisitionDate,
      depreciationMode: fixedAssets.depreciationMode,
      usefulLife: fixedAssets.usefulLife,
      netBookValue: fixedAssets.netBookValue,
      status: fixedAssets.status,
      disposalDate: fixedAssets.disposalDate,
      disposalValue: fixedAssets.disposalValue,
      soldTo: fixedAssets.soldTo,
    })
    .from(fixedAssets)
    .orderBy(sql`created_at`);
}

/** Cumul des amortissements déjà enregistrés pour un actif. */
async function assetDepreciationTotals(assetId: string) {
  const db = getDb();
  const rows = await db
    .select({ amount: assetDepreciations.amount, period: assetDepreciations.period })
    .from(assetDepreciations)
    .where(eq(assetDepreciations.assetId, assetId))
    .orderBy(sql`period`);
  let cumulative = 0;
  for (const r of rows) cumulative = roundMoney(cumulative + Number(r.amount));
  return { cumulative, lastPeriod: rows.length ? rows[rows.length - 1].period : null };
}

/**
 * Dotation mensuelle d'amortissement (US-O-22) pour un actif : linéaire =
 * valeur / durée ; dégressif = linéaire × coefficient sur la valeur nette,
 * borné à la valeur nette restante (fin de vie → dotation résiduelle).
 */
function monthlyDepreciation(
  acquisition: number,
  netBookValue: number,
  mode: 'lineaire' | 'degressif',
  usefulLifeMonths: number
): number {
  if (netBookValue <= 0) return 0;
  const lineaire = roundMoney(acquisition / usefulLifeMonths);
  if (mode === 'degressif') {
    const tauxLin = 1 / usefulLifeMonths;
    const degressif = roundMoney(netBookValue * tauxLin * degressiveCoefficient(usefulLifeMonths));
    return Math.min(Math.max(degressif, lineaire), netBookValue);
  }
  return Math.min(lineaire, netBookValue);
}

/**
 * Calcule la dotation du mois pour TOUS les actifs en service (US-O-22) :
 *  - enregistre asset_depreciations (idempotent par asset+period) ;
 *  - poste l'écriture D 681 | C 281/283 (idempotente par source) ;
 *  - met à jour la valeur nette de l'actif.
 */
export async function computeDepreciation(
  period: string,
  createdBy: string
): Promise<{ count: number }> {
  const db = getDb();
  const tenantId = await currentTenantId();
  const structureId = await currentStructureId();
  const assets = await db
    .select()
    .from(fixedAssets)
    .where(and(eq(fixedAssets.tenantId, tenantId), eq(fixedAssets.status, 'en_service')));

  let count = 0;
  for (const asset of assets) {
    const existing = await db
      .select({ id: assetDepreciations.id })
      .from(assetDepreciations)
      .where(and(eq(assetDepreciations.assetId, asset.id), eq(assetDepreciations.period, period)))
      .limit(1);
    if (existing[0]) continue; // mois déjà doté

    const acquisition = Number(asset.acquisitionValue);
    const vnc = Number(asset.netBookValue);
    const amount = monthlyDepreciation(acquisition, vnc, asset.depreciationMode, asset.usefulLife);
    if (amount <= 0) continue;

    const { cumulative } = await assetDepreciationTotals(asset.id);
    const newCumulative = roundMoney(cumulative + amount);

    const depreciationCode = asset.depreciationAccountId
      ? ((await getDb()
          .select({ code: chartAccounts.code })
          .from(chartAccounts)
          .where(eq(chartAccounts.id, asset.depreciationAccountId))
          .limit(1)
          .then(r => r[0]?.code)) ?? CLOSING_ACCOUNTS.amortissementsCorp)
      : CLOSING_ACCOUNTS.amortissementsCorp;

    await db.insert(assetDepreciations).values({
      tenantId,
      assetId: asset.id,
      period,
      amount: String(amount),
      cumulative: String(newCumulative),
    });

    await postEntry({
      journal: 'operations_diverses',
      entryDate: new Date(`${period}T12:00:00`),
      sourceType: 'amortissement',
      sourceId: stableUuid(`amortissement_${asset.id}_${period}`),
      lines: [
        { accountCode: CLOSING_ACCOUNTS.dotationsAmortissements, debit: amount, structureId },
        { accountCode: depreciationCode, credit: amount, structureId },
      ],
      createdBy,
    });
    await db
      .update(fixedAssets)
      .set({ netBookValue: String(roundMoney(vnc - amount)) })
      .where(eq(fixedAssets.id, asset.id));
    count++;
  }
  if (count > 0) {
    await auditWrite({
      entityType: 'fixed_assets',
      entityId: tenantId,
      action: 'depreciated',
      after: { period, count },
    });
  }
  return { count };
}

/**
 * Cession d'une immobilisation (US-O-22) : sortie du registre (statut 'cede')
 * + écritures — D 281/283 (amortissements cumulés) + D 471 (produit) ± résultat
 * de cession | C 2xxx (valeur brute). La pièce est équilibrée par construction.
 */
export async function disposeFixedAsset(
  assetId: string,
  input: { disposalDate: string; disposalValue: number; soldTo?: string },
  disposedBy: string
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const structureId = await currentStructureId();
  const asset = await db
    .select()
    .from(fixedAssets)
    .where(eq(fixedAssets.id, assetId))
    .limit(1)
    .then(r => r[0]);
  if (!asset) throw new HttpError('Immobilisation inconnue.', 404, 'not_found');
  if (asset.status !== 'en_service')
    throw new HttpError('Immobilisation déjà cédée ou sortie.', 409, 'conflict');

  const acquisition = Number(asset.acquisitionValue);
  const vnc = Number(asset.netBookValue);
  const cumul = roundMoney(acquisition - vnc);
  const produit = roundMoney(input.disposalValue);
  const perte = roundMoney(Math.max(0, vnc - produit));
  const gain = roundMoney(Math.max(0, produit - vnc));

  const depreciationCode = asset.depreciationAccountId
    ? ((await getDb()
        .select({ code: chartAccounts.code })
        .from(chartAccounts)
        .where(eq(chartAccounts.id, asset.depreciationAccountId))
        .limit(1)
        .then(r => r[0]?.code)) ?? CLOSING_ACCOUNTS.amortissementsCorp)
    : CLOSING_ACCOUNTS.amortissementsCorp;
  const assetCode = asset.chartAccountId
    ? ((await getDb()
        .select({ code: chartAccounts.code })
        .from(chartAccounts)
        .where(eq(chartAccounts.id, asset.chartAccountId))
        .limit(1)
        .then(r => r[0]?.code)) ?? '231000')
    : '231000';

  const lines: PostingLine[] = [
    { accountCode: depreciationCode, debit: cumul, structureId },
    { accountCode: CLOSING_ACCOUNTS.attente, debit: produit, structureId },
    { accountCode: assetCode, credit: acquisition, structureId },
  ];
  if (perte > 0)
    lines.push({ accountCode: CLOSING_ACCOUNTS.chargesExceptionnelles, debit: perte, structureId });
  if (gain > 0)
    lines.push({ accountCode: CLOSING_ACCOUNTS.produitsExceptionnels, credit: gain, structureId });

  await postEntry({
    journal: 'operations_diverses',
    entryDate: new Date(`${input.disposalDate}T12:00:00`),
    sourceType: 'cession_immobilisation',
    sourceId: stableUuid(`cession_${assetId}`),
    lines,
    createdBy: disposedBy,
  });
  const rows = await db
    .update(fixedAssets)
    .set({
      status: 'cede',
      disposalDate: input.disposalDate,
      disposalValue: String(produit),
      soldTo: input.soldTo ?? null,
      netBookValue: '0',
    })
    .where(eq(fixedAssets.id, assetId))
    .returning({ id: fixedAssets.id, status: fixedAssets.status });
  await auditWrite({
    entityType: 'fixed_assets',
    entityId: assetId,
    action: 'disposed',
    after: { disposalDate: input.disposalDate, value: produit },
  });
  return { id: rows[0].id, status: rows[0].status };
}

// ---------------------------------------------------------------------------
// SP13-T2 — Provisions pour créances douteuses (US-O-23)
// ---------------------------------------------------------------------------

/**
 * Calcul mensuel des provisions (US-O-23, collections.md §5) : le capital
 * restant dû des échéances impayées est classé par ancienneté et provisionné
 * au taux de sa catégorie ; la catégorie « saine » (1 % forfaitaire) couvre
 * l'encours à jour. UPSERT idempotent par (tenant, period, category).
 */
export async function computeProvisions(period: string, calculatedBy: string) {
  const db = getDb();
  const tenantId = await currentTenantId();

  // Classement par ancienneté (jours de retard) — jointure échéance → contrat.
  const rows = await db.execute<{ category: string; remaining: string }>(sql`
    SELECT CASE
        WHEN (CURRENT_DATE - i.due_date) BETWEEN 1 AND 30 THEN 'sous_surveillance'
        WHEN (CURRENT_DATE - i.due_date) BETWEEN 31 AND 90 THEN 'douteuse'
        WHEN (CURRENT_DATE - i.due_date) > 90 THEN 'compromise'
        ELSE 'saine'
      END AS category,
      (i.total - i.paid_amount)::text AS remaining
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE i.tenant_id = ${tenantId}
      AND c.status = 'actif'
      AND (i.total - i.paid_amount) > 0
      AND (i.due_date < CURRENT_DATE OR i.status = 'impayee')
  `);

  const bases: Record<ProvisionCategoryKey, number> = {
    saine: 0,
    sous_surveillance: 0,
    douteuse: 0,
    compromise: 0,
  };
  for (const r of rows.rows) {
    const cat = r.category as ProvisionCategoryKey;
    bases[cat] = roundMoney(bases[cat] + Number(r.remaining));
  }

  const result: { category: string; base: number; rate: number; provision: number; id: string }[] =
    [];
  for (const [category, base] of Object.entries(bases)) {
    if (category === 'saine') continue; // le forfait 1 % s'applique sur l'encours sain total ci-dessous
    const rate = PROVISION_RATES[category as keyof typeof PROVISION_RATES];
    const provision = roundMoney(base * rate);
    const rows2 = await db
      .insert(provisions)
      .values({
        tenantId,
        period,
        category: category as ProvisionCategoryKey,
        rate: String(rate),
        baseAmount: String(base),
        provisionAmount: String(provision),
        status: 'calculee',
      })
      .onConflictDoUpdate({
        target: [provisions.tenantId, provisions.period, provisions.category],
        set: {
          rate: String(rate),
          baseAmount: String(base),
          provisionAmount: String(provision),
          status: 'calculee',
        },
      })
      .returning({ id: provisions.id });
    result.push({ category, base, rate, provision, id: rows2[0].id });
  }

  // Forfait 1 % sur le portefeuille sain (échéances à jour non impayées).
  const sainRows = await db.execute<{ remaining: string }>(sql`
    SELECT (i.total - i.paid_amount)::text AS remaining
    FROM installments i
    JOIN loan_schedules ls ON ls.id = i.schedule_id
    JOIN contracts c ON c.id = ls.contract_id
    WHERE i.tenant_id = ${tenantId}
      AND c.status = 'actif'
      AND (i.total - i.paid_amount) > 0
      AND i.due_date >= CURRENT_DATE
      AND i.status != 'impayee'
  `);
  const baseSaine = roundMoney(sainRows.rows.reduce((s, r) => s + Number(r.remaining), 0));
  const provisionSaine = roundMoney(baseSaine * PROVISION_RATES.saine);
  const sainUpsert = await db
    .insert(provisions)
    .values({
      tenantId,
      period,
      category: 'saine',
      rate: String(PROVISION_RATES.saine),
      baseAmount: String(baseSaine),
      provisionAmount: String(provisionSaine),
      status: 'calculee',
    })
    .onConflictDoUpdate({
      target: [provisions.tenantId, provisions.period, provisions.category],
      set: {
        rate: String(PROVISION_RATES.saine),
        baseAmount: String(baseSaine),
        provisionAmount: String(provisionSaine),
        status: 'calculee',
      },
    })
    .returning({ id: provisions.id });
  result.push({
    category: 'saine',
    base: baseSaine,
    rate: PROVISION_RATES.saine,
    provision: provisionSaine,
    id: sainUpsert[0].id,
  });

  await auditWrite({
    entityType: 'provisions',
    entityId: tenantId,
    action: 'computed',
    after: { period, categories: result.length, by: calculatedBy },
  });
  return { period, provisions: result };
}

/**
 * Validation des provisions du mois (US-O-23) : la dotation (D 691 | C 491)
 * ou la reprise (D 491 | C 791) est comptabilisée par rapport au mois
 * précédent validé, puis les lignes passent en 'validee'.
 */
export async function validateProvisions(period: string, validatedBy: string) {
  const db = getDb();
  const structureId = await currentStructureId();
  const monthLines = await db
    .select()
    .from(provisions)
    .where(eq(provisions.period, period))
    .orderBy(sql`category`);

  if (monthLines.length === 0)
    throw new HttpError('Aucune provision calculée pour ce mois.', 404, 'not_found');

  const prevPeriod = prevMonthDate(period);
  const previous = await db
    .select({ category: provisions.category, provisionAmount: provisions.provisionAmount })
    .from(provisions)
    .where(
      and(eq(provisions.period, prevPeriod), sql`${provisions.status} IN ('validee', 'ajustee')`)
    );
  const prevByCategory = new Map(previous.map(p => [p.category, Number(p.provisionAmount)]));

  for (const line of monthLines) {
    const current = Number(line.provisionAmount);
    const prev = prevByCategory.get(line.category) ?? 0;
    const delta = roundMoney(current - prev);
    if (Math.abs(delta) > 0.001) {
      if (delta > 0) {
        await postEntry({
          journal: 'operations_diverses',
          entryDate: new Date(`${period}T12:00:00`),
          sourceType: 'dotation_provision',
          sourceId: line.id,
          lines: [
            { accountCode: CLOSING_ACCOUNTS.dotationsProvisions, debit: delta, structureId },
            { accountCode: CLOSING_ACCOUNTS.depreciationClients, credit: delta, structureId },
          ],
          createdBy: validatedBy,
        });
      } else {
        await postEntry({
          journal: 'operations_diverses',
          entryDate: new Date(`${period}T12:00:00`),
          sourceType: 'reprise_provision',
          sourceId: line.id,
          lines: [
            {
              accountCode: CLOSING_ACCOUNTS.depreciationClients,
              debit: Math.abs(delta),
              structureId,
            },
            {
              accountCode: CLOSING_ACCOUNTS.reprisesProvisions,
              credit: Math.abs(delta),
              structureId,
            },
          ],
          createdBy: validatedBy,
        });
      }
    }
    // La validation préserve la traçabilité d'un ajustement antérieur (US-O-23).
    const wasAdjusted = line.status === 'ajustee';
    await db
      .update(provisions)
      .set({
        status: 'validee',
        validatedBy,
        ...(wasAdjusted ? {} : { adjustedBy: null, justification: null }),
      })
      .where(eq(provisions.id, line.id));
  }
  await auditWrite({
    entityType: 'provisions',
    entityId: monthLines[0].id,
    action: 'validated',
    after: { period },
  });
  return { period, validated: monthLines.length };
}

function prevMonthDate(period: string): string {
  const [y, m] = period.split('-').map(Number);
  if (m === 1) return `${y - 1}-12-01`;
  return `${y}-${String(m - 1).padStart(2, '0')}-01`;
}

/** Ajustement d'une provision (US-O-23) : taux modifié + justification obligatoire. */
export async function adjustProvision(
  provisionId: string,
  rate: number,
  justification: string,
  adjustedBy: string
): Promise<{ id: string; status: string }> {
  const db = getDb();
  const structureId = await currentStructureId();
  if (!justification || justification.trim().length < 3) {
    throw new HttpError(
      'Justification obligatoire pour ajuster une provision (US-O-23).',
      400,
      'bad_request'
    );
  }
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new HttpError('Taux de provision invalide (0-1).', 400, 'bad_request');
  }
  const line = await db
    .select()
    .from(provisions)
    .where(eq(provisions.id, provisionId))
    .limit(1)
    .then(r => r[0]);
  if (!line) throw new HttpError('Provision inconnue.', 404, 'not_found');
  const previousAmount = Number(line.provisionAmount);
  const provisionAmount = roundMoney(Number(line.baseAmount) * rate);
  // Si la provision était déjà comptabilisée, l'écart d'ajustement est
  // immédiatement doté/repris (US-O-23 — « dotations/reprises comptabilisées »).
  if (line.status === 'validee' || (line.status === 'ajustee' && line.validatedBy)) {
    const delta = roundMoney(provisionAmount - previousAmount);
    if (Math.abs(delta) > 0.001) {
      if (delta > 0) {
        await postEntry({
          journal: 'operations_diverses',
          entryDate: new Date(`${line.period}T12:00:00`),
          sourceType: 'dotation_provision',
          sourceId: stableUuid(`ajust_${provisionId}`),
          lines: [
            { accountCode: CLOSING_ACCOUNTS.dotationsProvisions, debit: delta, structureId },
            { accountCode: CLOSING_ACCOUNTS.depreciationClients, credit: delta, structureId },
          ],
          createdBy: adjustedBy,
        });
      } else {
        await postEntry({
          journal: 'operations_diverses',
          entryDate: new Date(`${line.period}T12:00:00`),
          sourceType: 'reprise_provision',
          sourceId: stableUuid(`ajust_${provisionId}`),
          lines: [
            {
              accountCode: CLOSING_ACCOUNTS.depreciationClients,
              debit: Math.abs(delta),
              structureId,
            },
            {
              accountCode: CLOSING_ACCOUNTS.reprisesProvisions,
              credit: Math.abs(delta),
              structureId,
            },
          ],
          createdBy: adjustedBy,
        });
      }
    }
  }
  const rows = await db
    .update(provisions)
    .set({
      rate: String(rate),
      provisionAmount: String(provisionAmount),
      status: 'ajustee',
      justification: justification.trim(),
      adjustedBy,
    })
    .where(eq(provisions.id, provisionId))
    .returning({ id: provisions.id, status: provisions.status });
  await auditWrite({
    entityType: 'provisions',
    entityId: provisionId,
    action: 'adjusted',
    after: { rate, previousAmount, provisionAmount, justification: justification.trim() },
  });
  return { id: rows[0].id, status: rows[0].status };
}

/** Liste des provisions (mois optionnel). */
export async function listProvisions(period?: string) {
  const db = getDb();
  return db
    .select()
    .from(provisions)
    .where(period ? eq(provisions.period, period) : undefined)
    .orderBy(sql`period desc, category`);
}
