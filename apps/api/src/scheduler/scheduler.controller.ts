// GET /api/v1/scheduler/runs — traces d'exécution des tâches planifiées.
import { Controller, Get, Query, Req } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';

import { AuthError } from '../auth/errors.js';
import { gatePermission } from '../common/auth/permissions.js';
import { getDb } from '../db/context.js';

import { listJobs } from './registry.js';

@Controller('api/v1/scheduler')
export class SchedulerController {
  // Dernières exécutions (parametrage.lire) + tâches enregistrées.
  @Get('runs')
  async runs(
    @Req() req: Request,
    @Query('job') job?: string,
    @Query('limit') limit?: string
  ): Promise<Record<string, unknown>> {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    await gatePermission(req.auth.sub, 'parametrage', 'lire');
    const max = Math.min(200, Math.max(1, Number(limit) || 50));
    const rows = await getDb().execute<Record<string, unknown>>(sql`
      SELECT id, job_name AS "jobName", started_at AS "startedAt",
             finished_at AS "finishedAt", status, detail
        FROM scheduled_job_runs
       WHERE deleted_at IS NULL ${job ? sql`AND job_name = ${job}` : sql``}
       ORDER BY started_at DESC LIMIT ${max}`);
    return {
      runs: rows.rows,
      jobs: listJobs().map(j => ({ name: j.name, schedule: j.schedule })),
    };
  }
}
