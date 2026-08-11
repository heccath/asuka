// Routes d'authentification (SP1-T3) :
//  - authRouter (public, monté AVANT le middleware tenant — pas de tenant au
//    login) : POST /api/v1/auth/login, POST /api/v1/auth/otp/verify ;
//  - authProtectedRouter (monté APRÈS authenticate + tenant) :
//    POST /api/v1/auth/logout, POST /api/v1/auth/otp/request.
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';

import { AuthError } from '../auth/errors.js';
import { completeLoginWithOtp, login, logout, requestOtp, verifyOtp } from '../auth/service.js';
import { getDb } from '../db/context.js';
import { users } from '../db/schema.js';
import { authenticate } from '../middleware/auth.js';

export const authRouter = Router();
export const authProtectedRouter = Router();

// Limiteur simple par IP (security.md §2) : borne la force brute sur les
// identifiants et sur les codes OTP. Derrière un proxy (Vercel, nginx…),
// activer app.set('trust proxy', ...) en production.
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: 'too_many_requests',
    message: 'Trop de tentatives. Réessayez dans une minute.',
  },
});

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

interface LoginBody {
  identifier?: unknown;
  password?: unknown;
}

interface OtpBody {
  identifier?: unknown;
  purpose?: unknown;
  code?: unknown;
}

authRouter.use('/api/v1/auth/login', authLimiter);
authRouter.post('/api/v1/auth/login', async (req, res, next) => {
  try {
    const { identifier, password } = (req.body ?? {}) as LoginBody;
    if (!stringParam(identifier) || !stringParam(password)) {
      res.status(400).json({ error: 'identifier et password sont requis.' });
      return;
    }
    const result = await login(
      identifier.trim(),
      password,
      req.ip ?? null,
      req.header('user-agent') ?? null
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.use('/api/v1/auth/otp/verify', authLimiter);
authRouter.post('/api/v1/auth/otp/verify', async (req, res, next) => {
  try {
    const { identifier, purpose, code } = (req.body ?? {}) as OtpBody;
    if (!stringParam(purpose) || !stringParam(code)) {
      res.status(400).json({ error: 'purpose et code sont requis.' });
      return;
    }
    if (stringParam(identifier)) {
      // Seconde étape du login MFA (public — pas encore de tenant)
      const result = await completeLoginWithOtp(
        identifier.trim(),
        code,
        req.ip ?? null,
        req.header('user-agent') ?? null
      );
      res.json(result);
      return;
    }
    // Vérification d'OTP pour action sensible (utilisateur authentifié)
    if (!req.auth) {
      throw new AuthError('unauthorized', 'Jeton manquant.');
    }
    await verifyOtp(req.auth.sub, purpose, code);
    res.json({ verified: true });
  } catch (err) {
    next(err);
  }
});

// Les routes protégées exigent un jeton valide + session active (401 sinon).
authProtectedRouter.post('/api/v1/auth/logout', authenticate(true), async (req, res, next) => {
  try {
    await logout(req.auth?.jti ?? '');
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

authProtectedRouter.post(
  '/api/v1/auth/otp/request',
  authLimiter,
  authenticate(true),
  async (req, res, next) => {
    try {
      const { purpose } = (req.body ?? {}) as OtpBody;
      if (!stringParam(purpose)) {
        res.status(400).json({ error: 'purpose est requis.' });
        return;
      }
      if (!req.auth) {
        throw new AuthError('unauthorized', 'Jeton manquant.');
      }
      // Récipient du code : coordonnées de l'utilisateur courant (requête scopée
      // RLS dans la transaction de la requête — sa propre ligne est visible).
      const db = getDb();
      const rows = await db
        .select({ phone: users.phone, email: users.email })
        .from(users)
        .where(eq(users.id, req.auth.sub))
        .limit(1);
      const recipient = rows[0]?.phone ?? rows[0]?.email ?? 'utilisateur';
      const result = await requestOtp(req.auth.sub, purpose, recipient, req.auth.tid);
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
