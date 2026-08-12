import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';

import { pool } from './db/client.js';
import { metricsAuth, metricsHandler, metricsMiddleware } from './metrics/metrics.js';
import { authenticate } from './middleware/auth.js';
import { corsOptions, globalLimiter, httpLogger, logError, requestId, timeoutMiddleware } from './middleware/hardening.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { accountingRouter } from './routes/accounting.js';
import { authProtectedRouter, authRouter } from './routes/auth.js';
import { billingRouter } from './routes/billing.js';
import { cashRouter } from './routes/cash.js';
import { collectionsRouter } from './routes/collections.js';
import { creditsRouter } from './routes/credits.js';
import { healthRouter } from './routes/health.js';
import { importsRouter } from './routes/imports.js';
import { integrationsRouter } from './routes/integrations.js';
import { kycRouter } from './routes/kyc.js';
import { litigationRouter } from './routes/litigation.js';
import { meRouter } from './routes/me.js';
import { notificationsRouter } from './routes/notifications.js';
import { platformRouter } from './routes/platform.js';
import { portalRouter } from './routes/portal.js';
import { productsRouter } from './routes/products.js';
import { repaymentsRouter } from './routes/repayments.js';
import { reportingRouter } from './routes/reporting.js';

const app = express();
const port = Number(process.env.PORT) || 4000;

// Derrière un reverse-proxy (Vercel, nginx…), l'IP réelle du client est dans
// X-Forwarded-For : requis pour le rate limiting par IP (hardening SP9-T1).
app.set('trust proxy', 1);

app.use(helmet());
app.use(cors(corsOptions()));
app.use(express.json({ limit: '1mb' })); // body limit — security.md §6

// Observabilité (SP9-T3) : requestId + métriques + logs structurés
app.use(requestId);
app.use(metricsMiddleware);
app.use(httpLogger());

// Santé + métriques (hors auth/tenant — le scrape Prometheus n'a pas de jeton
// applicatif ; protéger /metrics via METRICS_TOKEN si exposé publiquement).
app.use(healthRouter);
app.use('/metrics', metricsAuth, metricsHandler);

// Authentification optionnelle : rend req.auth disponible en aval (dont la
// branche « action sensible » de otp/verify) sans bloquer les routes publiques.
app.use(authenticate());

// Auth publique (pas de tenant au login : login, 2e étape OTP)
app.use(authRouter);

// Limiteur global par IP (les routes d'auth gardent leur limiteur strict) +
// timeout : protège le pool de connexions des requêtes trop lentes.
app.use(globalLimiter);
app.use(timeoutMiddleware());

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

// Contentieux & radiation (Sprint 14–15)
app.use(litigationRouter);

// Reporting (Sprint 14–15)
app.use(reportingRouter);

// Console plateforme — onboarding opérateur (Sprint 16)
app.use(platformRouter);

// Intégrations & imports de migration (Sprint 17)
app.use(integrationsRouter);
app.use(importsRouter);
app.use(portalRouter);
app.use(productsRouter);
app.use(billingRouter);

// Comptabilité (Sprint 10–11)
app.use(accountingRouter);

// 404 JSON pour les routes inconnues (cohérence API — hardening SP9-T1)
app.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route introuvable.' });
});

// Erreurs JSON (AuthError → code + statut, sinon 500). Les 5xx sont journalisés
// de façon structurée (JSON) avec le requestId pour la corrélation.
const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const e = err as { status?: unknown; code?: unknown; message?: unknown } | undefined;
  const status = typeof e?.status === 'number' ? e.status : 500;
  const code = typeof e?.code === 'string' ? e.code : 'internal_error';
  if (status >= 500) {
    logError(err, req);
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
