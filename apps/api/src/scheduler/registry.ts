// Registre des tâches planifiées (docs/plan-finalisation.md D3).
//
// COMMENT ENREGISTRER UNE TÂCHE
// -----------------------------
//   import { registerJob } from '../scheduler/registry.js';
//
//   registerJob({
//     name: 'epargne.interets',            // unique, stable (clé du verrou et de la trace)
//     schedule: { monthly: { day: 1, hour: 3 } },
//     run: async () => ({ comptes: 12 }),  // le retour (JSON) est tracé dans `detail`
//   });
//
// Planifications possibles (heures et minutes en UTC) :
//   { everyMs: 3_600_000 }                       toutes les heures
//   { daily: { hour: 2, minute: 30 } }           une fois par jour, à partir de 02:30
//   { monthly: { day: 1, hour: 3, minute: 0 } }  une fois par mois, à partir du jour `day`
//
// Garanties du planificateur (SchedulerService) :
//  - un verrou consultatif PostgreSQL par tâche : une seule instance d'API l'exécute ;
//  - une ligne par exécution dans `scheduled_job_runs` (début, fin, statut, détail) ;
//  - une tâche quotidienne/mensuelle qui a réussi dans la période n'est pas relancée
//    (reprise après redémarrage incluse) ; une tâche en échec est retentée au tick suivant ;
//  - aucune planification si NODE_ENV=test ou SCHEDULER_DISABLED=1 ; `runJobNow(name)`
//    reste disponible pour les tests et l'exploitation.
//
// Une tâche tourne hors requête HTTP : pas de structure courante, donc la RLS laisse
// voir toutes les agences (comme les scripts). Elle doit être idempotente.
import { Logger } from '@nestjs/common';

export type JobSchedule =
  | { everyMs: number }
  | { daily: { hour: number; minute?: number } }
  | { monthly: { day: number; hour?: number; minute?: number } };

export interface JobDefinition {
  name: string;
  schedule: JobSchedule;
  run: () => Promise<unknown>;
}

const logger = new Logger('SchedulerRegistry');
const jobs = new Map<string, JobDefinition>();

/** Enregistre (ou remplace) une tâche. À appeler à l'import du module qui la porte. */
export function registerJob(job: JobDefinition): void {
  if (!job.name) throw new Error('registerJob : name requis.');
  if ('everyMs' in job.schedule && !(job.schedule.everyMs >= 1000)) {
    throw new Error('registerJob : everyMs doit valoir au moins 1000.');
  }
  if (jobs.has(job.name)) logger.warn(`Tâche « ${job.name} » remplacée.`);
  jobs.set(job.name, job);
}

export function getJob(name: string): JobDefinition | undefined {
  return jobs.get(name);
}

export function listJobs(): JobDefinition[] {
  return [...jobs.values()];
}

/** Retire une tâche (tests). */
export function unregisterJob(name: string): void {
  jobs.delete(name);
}

/**
 * Pure : la tâche est-elle à lancer ? `lastSuccess` = début de la dernière exécution
 * réussie (null si jamais), `lastAttempt` = début de la dernière tentative.
 */
export function isDue(
  schedule: JobSchedule,
  lastSuccess: Date | null,
  lastAttempt: Date | null,
  now: Date
): boolean {
  if ('everyMs' in schedule) {
    return !lastAttempt || now.getTime() - lastAttempt.getTime() >= schedule.everyMs;
  }
  if ('daily' in schedule) {
    const at = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        schedule.daily.hour,
        schedule.daily.minute ?? 0
      )
    );
    return now >= at && (!lastSuccess || lastSuccess < at);
  }
  const m = schedule.monthly;
  const day = Math.min(m.day, 28);
  const at = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), day, m.hour ?? 0, m.minute ?? 0)
  );
  return now >= at && (!lastSuccess || lastSuccess < at);
}
