// Client des exécutions planifiées (D3/D7) — /api/v1/scheduler/runs. Gate
// serveur : parametrage.lire. Écran en lecture seule (apps/web/src/app/bo/
// parametrage/page.tsx, onglet « Tâches planifiées »).
import { apiFetch } from './api';

export interface ApiSchedulerRun {
  id: string;
  jobName: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  detail: unknown;
}

export type ApiJobSchedule =
  | { everyMs: number }
  | { daily: { hour: number; minute?: number } }
  | { monthly: { day: number; hour?: number; minute?: number } };

export interface ApiSchedulerJob {
  name: string;
  schedule: ApiJobSchedule;
}

/** Libellé lisible d'une planification (`{daily:{hour:2}}` → « tous les jours à 02:00 »). */
export function formatSchedule(schedule: ApiJobSchedule): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  if ('everyMs' in schedule) {
    const minutes = Math.round(schedule.everyMs / 60_000);
    return `toutes les ${minutes} min`;
  }
  if ('daily' in schedule) {
    return `tous les jours à ${pad(schedule.daily.hour)}:${pad(schedule.daily.minute ?? 0)}`;
  }
  return `le ${schedule.monthly.day} de chaque mois à ${pad(schedule.monthly.hour ?? 0)}:${pad(schedule.monthly.minute ?? 0)}`;
}

export interface ApiSchedulerRuns {
  runs: ApiSchedulerRun[];
  jobs: ApiSchedulerJob[];
}

export async function fetchSchedulerRuns(job?: string): Promise<ApiSchedulerRuns> {
  const qs = job ? `?job=${encodeURIComponent(job)}` : '';
  return apiFetch<ApiSchedulerRuns>(`/api/v1/scheduler/runs${qs}`);
}
