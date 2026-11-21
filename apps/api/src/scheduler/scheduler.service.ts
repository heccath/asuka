// Planificateur : exécute les tâches du registre (voir registry.ts), avec un verrou
// consultatif PostgreSQL par tâche et une trace dans `scheduled_job_runs`.
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { pool } from '../db/client.js';

import { getJob, isDue, listJobs } from './registry.js';

export interface JobRunResult {
  /** `false` si la tâche est inconnue ou verrouillée par une autre instance. */
  ran: boolean;
  status: 'succes' | 'echec' | 'ignore';
  runId: string | null;
  detail: unknown;
}

const TICK_MS = 60_000;

export function schedulerDisabled(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.SCHEDULER_DISABLED === '1';
}

/**
 * Exécute une tâche immédiatement (tests, exploitation). Prend le verrou consultatif
 * de la tâche ; s'il est déjà pris, rend `{ ran: false, status: 'ignore' }`.
 */
export async function runJobNow(name: string): Promise<JobRunResult> {
  const job = getJob(name);
  if (!job) return { ran: false, status: 'ignore', runId: null, detail: { raison: 'inconnue' } };
  const conn = await pool.connect();
  try {
    const lock = await conn.query<{ locked: boolean }>(
      `SELECT pg_try_advisory_lock(hashtext($1)) AS locked`,
      [`scheduler:${name}`]
    );
    if (!lock.rows[0].locked) {
      return { ran: false, status: 'ignore', runId: null, detail: { raison: 'verrouillee' } };
    }
    try {
      const started = await conn.query<{ id: string }>(
        `INSERT INTO scheduled_job_runs (job_name) VALUES ($1) RETURNING id`,
        [name]
      );
      const runId = started.rows[0].id;
      let status: 'succes' | 'echec' = 'succes';
      let detail: unknown;
      try {
        detail = (await job.run()) ?? null;
      } catch (err) {
        status = 'echec';
        detail = { erreur: err instanceof Error ? err.message : String(err) };
      }
      await conn.query(
        `UPDATE scheduled_job_runs SET finished_at = now(), status = $2, detail = $3::jsonb
          WHERE id = $1::uuid`,
        [runId, status, JSON.stringify(detail ?? null)]
      );
      return { ran: true, status, runId, detail };
    } finally {
      await conn.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`scheduler:${name}`]);
    }
  } finally {
    conn.release();
  }
}

/** Lance les tâches échues (appelé à chaque tick). */
export async function runDueJobs(now = new Date()): Promise<string[]> {
  const launched: string[] = [];
  for (const job of listJobs()) {
    const r = await pool.query<{ last_success: Date | null; last_attempt: Date | null }>(
      `SELECT max(started_at) FILTER (WHERE status = 'succes') AS last_success,
              max(started_at) AS last_attempt
         FROM scheduled_job_runs WHERE job_name = $1 AND deleted_at IS NULL`,
      [job.name]
    );
    const row = r.rows[0];
    if (isDue(job.schedule, row?.last_success ?? null, row?.last_attempt ?? null, now)) {
      const res = await runJobNow(job.name);
      if (res.ran) launched.push(job.name);
    }
  }
  return launched;
}

@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timer: NodeJS.Timeout | null = null;

  onModuleInit(): void {
    if (schedulerDisabled()) return;
    const tick = () => {
      runDueJobs()
        .then(l => {
          if (l.length > 0) this.logger.log(`Tâches planifiées exécutées : ${l.join(', ')}.`);
        })
        .catch((err: unknown) => {
          this.logger.error(
            `Planificateur en échec : ${err instanceof Error ? err.message : String(err)}`
          );
        });
    };
    setTimeout(tick, 45_000).unref();
    this.timer = setInterval(tick, TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
}
