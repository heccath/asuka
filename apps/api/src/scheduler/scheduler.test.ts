/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await */
// Planificateur (D3) : registre, échéance, verrou consultatif, trace, désactivation en test.
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { JOB_ARREARS_SCAN, JOB_PROVISIONS, computeProvisionsDraft, currentPeriod } from './jobs.js';
import { getJob, isDue, listJobs, registerJob, unregisterJob } from './registry.js';
import { runJobNow, SchedulerService, schedulerDisabled } from './scheduler.service.js';

const ADMIN_URL = process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/asuka';

let admin: Client;
let reachable = true;

beforeAll(async () => {
  try {
    admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
  } catch {
    reachable = false;
    return;
  }
  await admin.query(`DELETE FROM scheduled_job_runs WHERE job_name LIKE 'test.sched.%'`);
});

afterAll(async () => {
  if (!reachable) return;
  try {
    await admin.query(`DELETE FROM scheduled_job_runs WHERE job_name LIKE 'test.sched.%'`);
    await admin.query(`DELETE FROM provisions WHERE period = '2031-03-01'`);
  } finally {
    await admin.end();
  }
});

describe('registre et échéances', () => {
  it('les tâches du recouvrement sont enregistrées', () => {
    expect(getJob(JOB_ARREARS_SCAN)).toBeDefined();
    expect(getJob(JOB_PROVISIONS)).toBeDefined();
    expect(listJobs().length).toBeGreaterThanOrEqual(2);
  });

  it('isDue : quotidien, mensuel, intervalle', () => {
    const daily = { daily: { hour: 2, minute: 0 } };
    const day = (h: number, d = 10) => new Date(Date.UTC(2030, 4, d, h, 0));
    expect(isDue(daily, null, null, day(1))).toBe(false);
    expect(isDue(daily, null, null, day(3))).toBe(true);
    expect(isDue(daily, day(2), day(2), day(3))).toBe(false);
    expect(isDue(daily, day(2, 9), day(2, 9), day(3))).toBe(true);
    // Échec du jour : on retente (pas de succès depuis l'heure prévue).
    expect(isDue(daily, day(2, 9), day(2), day(3))).toBe(true);

    const monthly = { monthly: { day: 1, hour: 3 } };
    expect(isDue(monthly, null, null, new Date(Date.UTC(2030, 4, 1, 2)))).toBe(false);
    expect(isDue(monthly, null, null, new Date(Date.UTC(2030, 4, 1, 4)))).toBe(true);
    expect(
      isDue(monthly, new Date(Date.UTC(2030, 4, 1, 3)), null, new Date(Date.UTC(2030, 4, 20)))
    ).toBe(false);
    expect(
      isDue(monthly, new Date(Date.UTC(2030, 3, 1, 3)), null, new Date(Date.UTC(2030, 4, 20)))
    ).toBe(true);

    const every = { everyMs: 60_000 };
    expect(isDue(every, null, null, new Date())).toBe(true);
    expect(isDue(every, null, new Date(), new Date())).toBe(false);
  });

  it('registerJob refuse un intervalle trop court', () => {
    expect(() =>
      registerJob({ name: 'test.sched.court', schedule: { everyMs: 10 }, run: async () => 1 })
    ).toThrow('everyMs');
  });
});

describe('exécution', () => {
  it('désactivé en test : aucun minuteur', () => {
    expect(schedulerDisabled()).toBe(true);
    const svc = new SchedulerService();
    svc.onModuleInit();
    expect((svc as unknown as { timer: unknown }).timer).toBeNull();
  });

  it('runJobNow trace une exécution réussie', async () => {
    if (!reachable) return;
    registerJob({
      name: 'test.sched.ok',
      schedule: { everyMs: 3_600_000 },
      run: async () => ({ traites: 3 }),
    });
    const r = await runJobNow('test.sched.ok');
    expect(r).toMatchObject({ ran: true, status: 'succes', detail: { traites: 3 } });
    const row = await admin.query(
      `SELECT status, detail, finished_at FROM scheduled_job_runs WHERE id = $1::uuid`,
      [r.runId]
    );
    expect(row.rows[0].status).toBe('succes');
    expect(row.rows[0].detail).toEqual({ traites: 3 });
    expect(row.rows[0].finished_at).not.toBeNull();
    unregisterJob('test.sched.ok');
  });

  it('runJobNow trace un échec sans lever', async () => {
    if (!reachable) return;
    registerJob({
      name: 'test.sched.ko',
      schedule: { everyMs: 3_600_000 },
      run: async () => {
        throw new Error('boum');
      },
    });
    const r = await runJobNow('test.sched.ko');
    expect(r).toMatchObject({ ran: true, status: 'echec', detail: { erreur: 'boum' } });
    unregisterJob('test.sched.ko');
  });

  it('runJobNow : tâche inconnue ignorée', async () => {
    const r = await runJobNow('test.sched.nexistepas');
    expect(r).toMatchObject({ ran: false, status: 'ignore' });
  });

  it('verrou consultatif : une exécution concurrente est ignorée', async () => {
    if (!reachable) return;
    let calls = 0;
    registerJob({
      name: 'test.sched.lock',
      schedule: { everyMs: 3_600_000 },
      run: async () => {
        calls += 1;
      },
    });
    await admin.query(`SELECT pg_advisory_lock(hashtext('scheduler:test.sched.lock'))`);
    try {
      const r = await runJobNow('test.sched.lock');
      expect(r).toMatchObject({ ran: false, status: 'ignore' });
      expect(calls).toBe(0);
    } finally {
      await admin.query(`SELECT pg_advisory_unlock(hashtext('scheduler:test.sched.lock'))`);
    }
    const again = await runJobNow('test.sched.lock');
    expect(again.ran).toBe(true);
    expect(calls).toBe(1);
    unregisterJob('test.sched.lock');
  });
});

describe('provisions mensuelles (brouillon)', () => {
  it('calcule le brouillon puis ne touche plus une période validée', async () => {
    if (!reachable) return;
    const now = new Date(Date.UTC(2031, 2, 5));
    expect(currentPeriod(now)).toBe('2031-03-01');
    const first = await computeProvisionsDraft(now);
    expect(first.skipped).toBe(false);
    const rows = await admin.query(
      `SELECT count(*)::int AS n FROM provisions WHERE period = '2031-03-01' AND status = 'calculee'`
    );
    expect(rows.rows[0].n).toBeGreaterThan(0);
    // Relance : idempotent (une ligne par catégorie).
    await computeProvisionsDraft(now);
    const again = await admin.query(
      `SELECT count(*)::int AS n FROM provisions WHERE period = '2031-03-01'`
    );
    expect(again.rows[0].n).toBe(rows.rows[0].n);
    // Validée par un humain : le planificateur ne la recalcule pas.
    await admin.query(`UPDATE provisions SET status = 'validee' WHERE period = '2031-03-01'`);
    const third = await computeProvisionsDraft(now);
    expect(third.skipped).toBe(true);
    const still = await admin.query(
      `SELECT count(*)::int AS n FROM provisions WHERE period = '2031-03-01' AND status = 'validee'`
    );
    expect(still.rows[0].n).toBe(rows.rows[0].n);
  });
});
