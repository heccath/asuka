// Middleware multi-tenant (SP1-T5, ADR-003) :
//  - une transaction par requête (les requêtes Drizzle de la route y restent) ;
//  - app.tenant_id dérivé du jeton d'accès (req.auth.tid — SP1-T3, ADR-003) ;
//    repli DEV : header X-Tenant-Id (supprimé quand l'auth couvre tout).
//  - COMMIT si la réponse < 400 (ou res.locals.commit === true — ex. un 409/422
//    métier renvoyé après des écritures légitimes), ROLLBACK sinon.
import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'pg';

import { requestContext } from '../db/context.js';

export function tenantMiddleware(pool: Pool) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const tenantId = req.auth?.tid ?? req.header('x-tenant-id');
      if (tenantId) {
        await client.query('SELECT app_set_current_tenant($1)', [tenantId]);
      }

      // Scopage par structure (migration 0005) : dérivé du jeton (claim sid),
      // jamais du client. Sans sid (compte plateforme / dev), le filtre
      // structure reste inactif (repli tenant seul).
      const structureId = req.auth?.sid ?? null;
      if (structureId) {
        await client.query('SELECT app_set_current_structure($1)', [structureId]);
      }

      // Acteur courant (migration 0006) : dérivé du jeton (req.auth.sub) pour
      // l'écriture d'audit (app_current_user) et les requêtes « moi ».
      const userId = req.auth?.sub ?? null;
      if (userId) {
        await client.query('SELECT app_set_current_user($1)', [userId]);
      }

      // Les handlers tournent dans le contexte ALS (même connexion) ;
      // on attend la fin de la réponse pour décider COMMIT / ROLLBACK.
      await requestContext.run(
        client,
        () =>
          new Promise<void>(resolve => {
            res.once('finish', () => resolve());
            res.once('close', () => resolve());
            next();
          })
      );

      const forceCommit = res.locals.commit === true;
      if (!forceCommit && res.statusCode >= 400) {
        await client.query('ROLLBACK').catch(() => undefined);
      } else {
        await client.query('COMMIT');
      }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      next(err instanceof Error ? err : new Error(String(err)));
    } finally {
      client.release();
    }
  };
}
