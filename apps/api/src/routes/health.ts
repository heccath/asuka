import { Router } from 'express';

import { pingDb } from '../db/client.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

healthRouter.get('/api/v1/health/db', async (_req, res) => {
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
});
