// =============================================================================
// Durcissement HTTP (SP9-T1 — security.md §6, DoD « aucun P0/P1 ouvert »)
//
//   - requestId        : X-Request-Id (corrélation logs ↔ support, audit) ;
//   - httpLogger       : logs structurés JSON — une ligne par requête ;
//   - corsOptions      : origines restreintes via CORS_ORIGINS (sinon * en dev) ;
//   - globalLimiter    : limiteur global par IP (les routes d'auth gardent leur
//                        limiteur strict dédié — routes/auth.ts) ;
//   - timeoutMiddleware: abandon propre des requêtes trop longues ;
//   - logError         : journalisation structurée des erreurs 5xx.
//
// ⚠️ L'IP réelle derrière un reverse-proxy (Vercel, nginx…) nécessite
// `app.set('trust proxy', 1)` (fait dans index.ts) pour que le rate limiting
// frappe l'IP du client et non celle du proxy.
// =============================================================================
import { randomUUID } from 'node:crypto';

import type { CorsOptions } from 'cors';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Identifiant de corrélation (X-Request-Id). */
      id?: string;
    }
  }
}

/** Assigne un X-Request-Id (généré si absent) à chaque requête. */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const id = req.header('x-request-id') ?? randomUUID();
  req.id = id;
  res.setHeader('X-Request-Id', id);
  next();
}

/** Logs structurés JSON — une ligne par requête (collecte : stdout).
 *  Les scrapes Prometheus (/metrics) et les sondes de santé sont exclus : ce
 *  serait du bruit (4 lignes/min dès que le scrape est actif). */
export function httpLogger(): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const path = req.originalUrl ?? req.path;
    if (path === '/metrics' || path === '/health' || path === '/api/v1/health/db') {
      next();
      return;
    }
    const start = Date.now();
    res.once('finish', () => {
      const line = {
        ts: new Date().toISOString(),
        level: 'info',
        type: 'http',
        requestId: req.id ?? null,
        method: req.method,
        path: req.originalUrl ?? req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
        tenantId: req.auth?.tid ?? null,
        userId: req.auth?.sub ?? null,
        ip: req.ip ?? null,
      };
      // eslint-disable-next-line no-console
      console.log(JSON.stringify(line));
    });
    next();
  };
}

/** Journalise une erreur structurée (5xx — index.ts errorHandler). */
export function logError(err: unknown, req?: Request): void {
  const e = err as { status?: unknown; code?: unknown; message?: unknown; stack?: unknown };
  const line = {
    ts: new Date().toISOString(),
    level: 'error',
    type: 'error',
    requestId: req?.id ?? null,
    code: typeof e?.code === 'string' ? e.code : 'internal_error',
    status: typeof e?.status === 'number' ? e.status : 500,
    message: e?.message ?? String(err),
    stack: typeof e?.stack === 'string' ? e.stack : undefined,
  };
  // eslint-disable-next-line no-console
  console.error(JSON.stringify(line));
}

/**
 * Options CORS : origines autorisées depuis CORS_ORIGINS (séparées par des
 * virgules). Absent ou `*` → toutes origines (défaut dev). En production
 * pilote, renseigner l'URL exacte du front (ex. https://app.soleil.imf).
 */
export function corsOptions(): CorsOptions {
  const raw = process.env.CORS_ORIGINS;
  if (!raw || raw === '*') return {};
  const origins = raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  return { origin: origins };
}

/** Limiteur global par IP (socle : mémoire — une instance API en pilote). */
export const globalLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'too_many_requests',
    message: 'Trop de requêtes. Réessayez dans une minute.',
  },
});

/**
 * Abandon des requêtes au-delà de `ms` (réponse 503 si rien n'a été envoyé).
 * ⚠️ Timer applicatif (et non `res.setTimeout`, qui armerait le timeout du
 * socket et tuerait les connexions keep-alive 30 s après chaque réponse) :
 * effacé à la fin de la requête, `unref()` pour ne pas tenir le processus.
 */
export function timeoutMiddleware(ms = 30_000): (req: Request, res: Response, next: NextFunction) => void {
  return (_req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        res.status(503).json({
          error: 'request_timeout',
          message: 'La requête a dépassé le délai autorisé.',
        });
      }
      res.destroy();
    }, ms);
    timer.unref?.();
    res.once('finish', () => clearTimeout(timer));
    res.once('close', () => clearTimeout(timer));
    next();
  };
}
