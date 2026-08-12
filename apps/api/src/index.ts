import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';

import { pool } from './db/client.js';
import { authenticate } from './middleware/auth.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { authProtectedRouter, authRouter } from './routes/auth.js';
import { cashRouter } from './routes/cash.js';
import { collectionsRouter } from './routes/collections.js';
import { creditsRouter } from './routes/credits.js';
import { healthRouter } from './routes/health.js';
import { kycRouter } from './routes/kyc.js';
import { meRouter } from './routes/me.js';
import { notificationsRouter } from './routes/notifications.js';
import { repaymentsRouter } from './routes/repayments.js';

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
app.use(meRouter);
app.use(notificationsRouter);

// Parcours Clients & KYC (Sprint 3–4) — inscription publique + décisions
app.use(kycRouter);

// Crédits & décaissement (Sprint 5–6)
app.use(creditsRouter);

// Caisse & trésorerie (Sprint 5–6)
app.use(cashRouter);

// Remboursements & recouvrement (Sprint 7–8)
app.use(repaymentsRouter);
app.use(collectionsRouter);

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
