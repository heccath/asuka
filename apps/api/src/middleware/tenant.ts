// Middleware multi-tenant (SP1-T5, ADR-003) :
//  - une transaction par requête (les requêtes Drizzle de la route y restent) ;
//  - COMMIT si la réponse < 400, ROLLBACK sinon.
//
// Architecture :
//   getDb() → Drizzle(poolClient) ✅ RLS
//   getPrisma() → PrismaClient singleton ⚠️ pas de RLS
import type { NextFunction, Request, Response } from 'express';

import { requestContext } from '../db/context.js';
import { getRequestPool } from '../db/establishment-context.js';

// Opérateur unique OU IMF identifiée (establishmentMiddleware, monté avant
// celui-ci) : getRequestPool() renvoie le pool de l'IMF résolue pour cette
// requête, ou le pool par défaut sinon — jamais un paramètre fixé au
// bootstrap, pour que chaque requête puisse viser une base différente.
export function tenantMiddleware() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const pool = getRequestPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Opérateur unique (migration 0052) : plus de session tenant. Le
      // middleware conserve la transaction par requête et le scopage
      // STRUCTURE (agence), qui est un besoin métier indépendant.

      let structureId: string | null = req.auth?.sid ?? null;

      const requested = req.header('x-structure');
      if (requested && req.auth?.sub) {
        const scoped = await client.query<{ ok: boolean }>(
          `SELECT EXISTS (
             SELECT 1 FROM unnest(app_visible_structures()) s WHERE s = $1::uuid
           ) AS ok`,
          [requested]
        );
        if (!scoped.rows[0]?.ok) {
          res.status(403).json({
            error: 'forbidden',
            message: 'Structure hors périmètre de consultation.',
          });
          await client.query('COMMIT').catch(() => undefined);
          return;
        }
        structureId = requested;
      }

      if (structureId) {
        await client.query('SELECT app_set_current_structure($1)', [structureId]);
      }

      const userId = req.auth?.sub ?? null;
      if (userId) {
        await client.query('SELECT app_set_current_user($1)', [userId]);
      }

      const impersonatorId = req.auth?.imp ?? null;
      if (impersonatorId) {
        await client.query('SELECT app_set_current_impersonator($1)', [impersonatorId]);
      }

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
