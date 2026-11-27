// Séries mensuelles du tableau de bord (docs/plan-dashboard-reference.md §4).
//
// Renvoie les 12 derniers mois civils (UTC) avec, pour chacun :
//  - décaissements exécutés (montant net) ;
//  - remboursements encaissés ;
//  - épargne nette (dépôts + intérêts − retraits ; les transferts internes ne changent
//    pas l'épargne totale et sont exclus).
// Un mois sans opération vaut 0 (jamais de trou). `hasHistory` indique si au moins un
// mouvement existe sur la période : sans historique, l'écran affiche « historique
// insuffisant » au lieu de courbes vides.
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';

export interface MonthPoint {
  /** Premier jour du mois, AAAA-MM-01. */
  month: string;
  decaisse: number;
  rembourse: number;
  epargneNette: number;
}

export interface SeriesResult {
  months: MonthPoint[];
  hasHistory: boolean;
}

/** Liste les `count` derniers mois civils UTC se terminant au mois de `now`. */
export function lastMonths(now: Date, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`);
  }
  return out;
}

export async function monthlySeries(now: Date = new Date(), count = 12): Promise<SeriesResult> {
  const months = lastMonths(now, count);
  const from = months[0];
  const db = getDb();

  const dec = await db.execute<{ m: string; v: string }>(sql`
    SELECT to_char(date_trunc('month', created_at), 'YYYY-MM-DD') AS m,
           COALESCE(SUM(net_amount), 0)::text AS v
      FROM disbursements
     WHERE status = 'execute' AND created_at >= ${from}::date
     GROUP BY 1`);

  const rem = await db.execute<{ m: string; v: string }>(sql`
    SELECT to_char(date_trunc('month', created_at), 'YYYY-MM-DD') AS m,
           COALESCE(SUM(amount), 0)::text AS v
      FROM repayments
     WHERE created_at >= ${from}::date
     GROUP BY 1`);

  const sav = await db.execute<{ m: string; v: string }>(sql`
    SELECT to_char(date_trunc('month', created_at), 'YYYY-MM-DD') AS m,
           COALESCE(SUM(CASE
             WHEN type IN ('depot', 'interets_crediteurs') THEN amount
             WHEN type = 'retrait' THEN -amount
             ELSE 0 END), 0)::text AS v
      FROM savings_transactions
     WHERE created_at >= ${from}::date
     GROUP BY 1`);

  const toMap = (rows: { m: string; v: string }[]) => new Map(rows.map(r => [r.m, Number(r.v)]));
  const decMap = toMap(dec.rows);
  const remMap = toMap(rem.rows);
  const savMap = toMap(sav.rows);

  const points: MonthPoint[] = months.map(month => ({
    month,
    decaisse: decMap.get(month) ?? 0,
    rembourse: remMap.get(month) ?? 0,
    epargneNette: savMap.get(month) ?? 0,
  }));
  const hasHistory = points.some(
    p => p.decaisse !== 0 || p.rembourse !== 0 || p.epargneNette !== 0
  );
  return { months: points, hasHistory };
}
