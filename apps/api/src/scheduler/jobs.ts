// Tâches planifiées du recouvrement (D3). Importé par SchedulerModule.
import { sql } from 'drizzle-orm';

import { computeProvisions } from '../accounting/closing.js';
import { runDueCampaigns } from '../campaigns/service.js';
import { runArrearsScan } from '../collections/service.js';
import { getDb } from '../db/context.js';
import { reactivateExpiredMoratoria } from '../repayments/moratorium.js';
import { runDueReports } from '../reporting/service.js';
import { accrueMonthlyInterest } from '../savings/interest.js';

import { registerJob } from './registry.js';

export const JOB_ARREARS_SCAN = 'recouvrement.scan_impayes';
export const JOB_PROVISIONS = 'comptabilite.provisions_brouillon';
export const JOB_SAVINGS_INTEREST = 'epargne.interets_mensuels';
export const JOB_CAMPAIGNS = 'campagnes.relances';
export const JOB_REPORTS = 'reporting.programmes';
export const JOB_MORATORIA = 'contrats.moratoires_echus';

/** Premier jour du mois courant (AAAA-MM-01, UTC). */
export function currentPeriod(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * Calcul du BROUILLON des provisions du mois. Si le mois contient déjà des lignes
 * validées ou ajustées, rien n'est recalculé (computeProvisions écraserait leur statut) :
 * la validation, qui comptabilise, reste un acte humain.
 */
export async function computeProvisionsDraft(
  now = new Date()
): Promise<{ period: string; skipped: boolean; categories?: number }> {
  const period = currentPeriod(now);
  const existing = await getDb().execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM provisions
     WHERE period = ${period}::date AND status IN ('validee', 'ajustee')`);
  if ((existing.rows[0]?.n ?? 0) > 0) return { period, skipped: true };
  const r = await computeProvisions(period, 'planificateur');
  return { period, skipped: false, categories: r.provisions.length };
}

// Chaque nuit à 02:00 UTC : l'impayé de la veille apparaît dans la file du matin.
registerJob({
  name: JOB_ARREARS_SCAN,
  schedule: { daily: { hour: 2, minute: 0 } },
  run: () => runArrearsScan(),
});

// Le 1er de chaque mois à 03:00 UTC : provisions en brouillon (validation humaine).
registerJob({
  name: JOB_PROVISIONS,
  schedule: { monthly: { day: 1, hour: 3 } },
  run: () => computeProvisionsDraft(),
});

// Le 1er de chaque mois à 04:00 UTC : intérêts d'épargne du mois ÉCOULÉ.
// Idempotent par compte et par mois (savings_interest_accruals), donc rejouable.
registerJob({
  name: JOB_SAVINGS_INTEREST,
  schedule: { monthly: { day: 1, hour: 4 } },
  run: () => {
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
    return accrueMonthlyInterest(lastMonth);
  },
});

// Toutes les 5 minutes : campagnes de relance échues.
registerJob({
  name: JOB_CAMPAIGNS,
  schedule: { everyMs: 5 * 60 * 1000 },
  run: () => runDueCampaigns(),
});

// Chaque jour à 05:00 UTC : rapports programmés échus.
registerJob({
  name: JOB_REPORTS,
  schedule: { daily: { hour: 5, minute: 0 } },
  run: () => runDueReports(),
});

// Chaque nuit à 01:30 UTC : échéances suspendues dont la grâce est passée.
registerJob({
  name: JOB_MORATORIA,
  schedule: { daily: { hour: 1, minute: 30 } },
  run: () => reactivateExpiredMoratoria(),
});
