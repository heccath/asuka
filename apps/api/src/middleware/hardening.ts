// =============================================================================
// Durcissement HTTP (SP9-T1 — security.md §6, DoD « aucun P0/P1 ouvert »)
//
//   - requestId        : X-Request-Id (corrélation logs ↔ support, audit) ;
//   - httpLogger       : logs lisibles (JSON si LOG_FORMAT=json) — 1 ligne/req ;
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

// ---------------------------------------------------------------------------
// Sortie terminal — format humain par défaut, JSON sur LOG_FORMAT=json.
// ---------------------------------------------------------------------------

/** Mode machine (collecte/agrégateur) : LOG_FORMAT=json. */
function jsonMode(): boolean {
  return process.env.LOG_FORMAT === 'json';
}

const ANSI = {
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  reset: '\x1b[0m',
} as const;

function hhmmss(d: Date): string {
  return d.toTimeString().slice(0, 8);
}

function statusColor(status: number): string {
  const c = status < 300 ? ANSI.green : status < 500 ? ANSI.yellow : ANSI.red;
  return `${c}${status}${ANSI.reset}`;
}

/** Identifiant court (8 premiers caractères) ou « — ». */
function short(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '—';
}

/** Journalise une ligne HTTP accès : `[13:51:14] POST /path → 201 (417ms)`. */
function emitHttp(
  req: Request,
  status: number,
  durationMs: number,
  extra?: { tenantId: string | null; userId: string | null }
): void {
  const path = req.originalUrl ?? req.path;
  if (jsonMode()) {
    // eslint-disable-next-line no-console
    console.log(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: status >= 500 ? 'error' : 'info',
        type: 'http',
        requestId: req.id ?? null,
        method: req.method,
        path,
        status,
        durationMs,
        tenantId: extra?.tenantId ?? null,
        userId: extra?.userId ?? null,
        ip: req.ip ?? null,
      })
    );
    return;
  }
  const who =
    extra && (extra.tenantId || extra.userId)
      ? ` ${ANSI.dim}· t:${short(extra.tenantId)} u:${short(extra.userId)}${ANSI.reset}`
      : '';
  // eslint-disable-next-line no-console
  console.log(
    `${ANSI.dim}[${hhmmss(new Date())}]${ANSI.reset} ${req.method} ${path} → ${statusColor(status)} ${ANSI.dim}(${durationMs}ms)${ANSI.reset}${who}`
  );
}

/** Logs d'accès — une ligne lisible par requête (JSON si LOG_FORMAT=json).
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
      emitHttp(req, res.statusCode, Date.now() - start, {
        tenantId: req.auth?.tid ?? null,
        userId: req.auth?.sub ?? null,
      });
    });
    next();
  };
}

/** Journalise une erreur structurée (5xx — index.ts errorHandler). */
/** Journalise une erreur métier 4xx : `[13:51:14] ⚠ 403 POST /path — message`. */
export function logWarn(req: Request | undefined, status: number, code: string, message: string): void {
  if (jsonMode()) {
    const line = {
      ts: new Date().toISOString(),
      level: 'warn',
      type: 'http_error',
      requestId: req?.id ?? null,
      method: req?.method ?? null,
      path: req?.originalUrl ?? req?.path ?? null,
      tenantId: req?.auth?.tid ?? null,
      userId: req?.auth?.sub ?? null,
      status,
      code,
      message,
    };
    // eslint-disable-next-line no-console
    console.warn(JSON.stringify(line));
    return;
  }
  // eslint-disable-next-line no-console
  console.warn(
    `${ANSI.dim}[${hhmmss(new Date())}]${ANSI.reset} ${ANSI.yellow}⚠ ${status} ${code}${ANSI.reset} ${req?.method ?? ''} ${req?.originalUrl ?? ''} — ${message}`
  );
}

interface PgLike {
  detail?: unknown;
  hint?: unknown;
  constraint?: unknown;
  table?: unknown;
}

/** Journalise une erreur serveur (5xx) — lisible, avec la cause PostgreSQL. */
export function logError(err: unknown, req?: Request): void {
  const e = err as {
    name?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    stack?: unknown;
  } & PgLike;
  const pgCode = typeof e?.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code) ? e.code : undefined;

  if (jsonMode()) {
    const line: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level: 'error',
      type: 'error',
      requestId: req?.id ?? null,
      method: req?.method ?? null,
      path: req?.originalUrl ?? req?.path ?? null,
      tenantId: req?.auth?.tid ?? null,
      userId: req?.auth?.sub ?? null,
      name: e?.name ?? null,
      code: pgCode ?? 'internal_error',
      message: e?.message ?? String(err),
    };
    if (pgCode) {
      line.pgCode = pgCode;
      if (typeof e.constraint === 'string') line.pgConstraint = e.constraint;
      if (typeof e.detail === 'string') line.pgDetail = e.detail;
      if (typeof e.hint === 'string') line.pgHint = e.hint;
      if (typeof e.table === 'string') line.pgTable = e.table;
    }
    if (typeof e?.stack === 'string') line.stack = e.stack.split('\n').slice(0, 6).join('\n');
    // eslint-disable-next-line no-console
    console.error(JSON.stringify(line));
    return;
  }

  // Format humain : en-tête + message + cause pg + frames utiles.
  const head =
    typeof e?.status === 'number' ? `${e.status}` : pgCode ? `500 (pg ${pgCode})` : '500';
  const lines: string[] = [
    `${ANSI.dim}[${hhmmss(new Date())}]${ANSI.reset} ${ANSI.red}✖ ${head}${ANSI.reset} ${req?.method ?? ''} ${req?.originalUrl ?? ''}`,
    `  ${String(e?.message ?? err)}`,
  ];
  if (pgCode) {
    const bits = [
      typeof e.constraint === 'string' ? e.constraint : null,
      typeof e.detail === 'string' ? e.detail : null,
      typeof e.hint === 'string' ? `hint: ${e.hint}` : null,
      typeof e.table === 'string' ? `table: ${e.table}` : null,
    ].filter(Boolean);
    lines.push(`  ${ANSI.yellow}pg ${pgCode}${bits.length ? ` · ${bits.join(' · ')}` : ''}${ANSI.reset}`);
  }
  if (typeof e?.stack === 'string') {
    const frames = e.stack
      .split('\n')
      .slice(1)
      .map(s => s.trim())
      .filter(s => s.length > 0 && !/node_modules|node:internal/.test(s))
      .slice(0, 2);
    for (const f of frames) lines.push(`  ${ANSI.dim}${f}${ANSI.reset}`);
  }
  lines.push(
    `  ${ANSI.dim}req ${short(req?.id)} · tenant ${short(req?.auth?.tid)} · user ${short(req?.auth?.sub)}${ANSI.reset}`
  );
  // eslint-disable-next-line no-console
  console.error(lines.join('\n'));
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
