// Controller Health (SP21-T3, ADR-006) — reproduit routes/health.ts.
import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';

import { pingDb } from '../db/client.js';

@Controller()
export class HealthController {
  @Get('health')
  health(): { status: string; timestamp: string; uptime: number } {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
    };
  }

  // Réponse manuelle (@Res) : le contrat 503 de /health/db n'est PAS le format
  // d'erreur standard ({error, message}) mais { status, db, message }.
  @Get('api/v1/health/db')
  async healthDb(@Res() res: Response): Promise<void> {
    try {
      const info = await pingDb();
      res.json({ status: 'ok', db: 'connected', ...info });
    } catch (err) {
      res.status(503).json({
        status: 'error',
        db: 'unreachable',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
