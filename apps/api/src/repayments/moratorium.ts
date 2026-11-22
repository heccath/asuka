// Réactivation des échéances suspendues par un moratoire (défaut relevé en D1).
//
// Un moratoire passe les échéances à « suspendue » avec une date de fin de grâce
// (`grace_until`). Sans ce traitement, elles restaient suspendues à vie : ni
// relancées, ni comptées comme impayées, ni soldables. À la fin de la grâce, chaque
// échéance redevient « à venir » et sa date d'échéance est reportée à la fin de la
// grâce. Idempotent : une échéance déjà réactivée n'est plus « suspendue ».
//
// Appelé par le planificateur (job `contrats.moratoires_echus`, voir scheduler/jobs.ts).
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';

export interface ReactivationResult {
  reactivated: number;
}

export async function reactivateExpiredMoratoria(
  now: Date = new Date()
): Promise<ReactivationResult> {
  const today = now.toISOString().slice(0, 10);
  const rows = await getDb().execute<{ id: string }>(sql`
    UPDATE installments
       SET status = 'a_venir',
           due_date = grace_until,
           grace_until = NULL
     WHERE status = 'suspendue'
       AND grace_until IS NOT NULL
       AND grace_until <= ${today}::date
    RETURNING id`);
  return { reactivated: rows.rowCount ?? rows.rows.length };
}
