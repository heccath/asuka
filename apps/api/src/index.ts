import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';

import { pool } from './db/client.js';
import { getDb } from './db/context.js';
import { tenants } from './db/schema.js';
import { authenticate } from './middleware/auth.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { authProtectedRouter, authRouter } from './routes/auth.js';
import { healthRouter } from './routes/health.js';

const app = express();
const port = Number(process.env.PORT) || 4000;

app.use(helmet());
app.use(cors());
app.use(express.json());

// Santé (hors auth/tenant)
app.use(healthRouter);

// Authentification optionnelle : rend req.auth disponible en aval (dont la
// branche « action sensible » de otp/verify) sans bloquer les routes publiques.
app.use(authenticate());

// Auth publique (pas de tenant au login : login, 2e étape OTP)
app.use(authRouter);

// Transaction + tenant dérivé du jeton (ADR-003) — le header X-Tenant-Id
// reste un repli dev.
app.use(tenantMiddleware(pool));

// Routes protégées (requièrent un jeton valide + session active)
app.use(authProtectedRouter);

// Exemple scopé RLS : renvoie le tenant courant (0 ligne si non authentifié).
// Les requêtes passent par getDb() → restent dans la transaction + le scopage.
app.get('/api/v1/me', async (_req, res) => {
  const db = getDb();
  const rows = await db.select().from(tenants);
  res.json({ tenants: rows });
});

// Erreurs JSON (AuthError → code + statut, sinon 500)
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const e = err as { status?: unknown; code?: unknown; message?: unknown } | undefined;
  const status = typeof e?.status === 'number' ? e.status : 500;
  const code = typeof e?.code === 'string' ? e.code : 'internal_error';
  if (status >= 500) {
    console.error(err);
  }
  res.status(status).json({
    error: code,
    message:
      status >= 500 ? 'Erreur interne.' : typeof e?.message === 'string' ? e.message : 'Erreur.',
  });
};
app.use(errorHandler);

app.listen(port, () => {
  console.log(`🚀 Server running on http://localhost:${port}`);
});
