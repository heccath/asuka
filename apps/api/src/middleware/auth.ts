// Authentification des requêtes (SP1-T3) : header Authorization: Bearer → req.auth.
// Le jeton est vérifié (signature HS256 + expiration) ET la session doit être
// active (user_sessions non révoquée — révocation à distance, security.md §2).
// `authenticate()` est optionnelle par défaut (req.auth défini si jeton valide) ;
// `authenticate(true)` refuse la requête sans jeton valide (401).
import type { NextFunction, Request, Response } from 'express';

import { AuthError } from '../auth/errors.js';
import { sessionIsValid, verifyAccessToken, type AccessTokenPayload } from '../auth/tokens.js';
import { getPool } from '../db/client.js';
import { establishmentContext } from '../db/establishment-context.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AccessTokenPayload;
    }
  }
}

export function authenticate(required = false) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const header = req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
    if (!token) {
      if (required) {
        next(new AuthError('unauthorized', 'Jeton manquant.'));
      } else {
        next();
      }
      return;
    }
    const payload = await verifyAccessToken(token);
    if (!payload) {
      if (required) {
        next(new AuthError('unauthorized', 'Jeton invalide ou expiré.'));
      } else {
        next();
      }
      return;
    }
    // Vérifie la session sur le pool de L'IMF PORTÉE PAR LE JETON (le claim
    // `est` n'est pas encore digne de confiance à ce stade, mais c'est
    // justement ce que cette vérification établit — un jeton visant une IMF
    // inconnue ou inactive est rejeté comme n'importe quel jeton invalide,
    // pas différemment). establishmentMiddleware (monté après celui-ci)
    // résoudra à nouveau le pool pour le reste de la requête, une fois
    // req.auth posé.
    let sessionPool;
    try {
      sessionPool = await getPool(payload.est);
    } catch {
      if (required) {
        next(new AuthError('unauthorized', 'Jeton invalide ou expiré.'));
      } else {
        next();
      }
      return;
    }
    const active = await establishmentContext.run(
      { pool: sessionPool, slug: payload.est ?? '' },
      () => sessionIsValid(payload.jti)
    );
    if (!active) {
      if (required) {
        next(new AuthError('unauthorized', 'Session révoquée ou expirée.'));
      } else {
        next();
      }
      return;
    }
    req.auth = payload;
    next();
  };
}
