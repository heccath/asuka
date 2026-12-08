// Résout l'IMF de la requête (PLAN-P3-connexions, PLAN-P4-connexion) et pose
// le pool correspondant dans establishmentContext pour toute la durée de la
// requête — AVANT tenantMiddleware, qui lira ce pool au lieu du pool fixe.
//
// Mono-IMF (ASUKA_CONTROL_URL absent) : court-circuite immédiatement, aucune
// requête au registre, comportement historique inchangé.
//
// Résolution du slug, dans cet ordre :
//   1. req.auth.est (jeton déjà vérifié par authenticate(), middleware
//      monté avant celui-ci) — le cas normal pour une route authentifiée ;
//   2. req.body.est — login et les routes publiques du portail client, où
//      aucun jeton n'existe encore pour porter le slug.
// Sans slug résolu (ni l'un ni l'autre), la requête continue sur le pool par
// défaut : /health, /metrics, et toute route qui n'a pas encore besoin de
// savoir quelle IMF est visée.
import type { NextFunction, Request, Response } from 'express';

import { getPool, InactiveEstablishmentError, UnknownEstablishmentError } from '../db/client.js';
import { establishmentContext } from '../db/establishment-context.js';
import { isMultiImf } from '../db/establishments.js';

export function establishmentMiddleware() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!isMultiImf()) {
      next();
      return;
    }

    const bodyEst =
      req.body &&
      typeof req.body === 'object' &&
      typeof (req.body as { est?: unknown }).est === 'string'
        ? (req.body as { est: string }).est
        : undefined;
    const slug = req.auth?.est ?? bodyEst;

    if (!slug) {
      next();
      return;
    }

    try {
      const pool = await getPool(slug);
      establishmentContext.run({ pool, slug }, () => next());
    } catch (err) {
      if (err instanceof UnknownEstablishmentError) {
        res.status(401).json({ error: 'unknown_establishment', message: err.message });
        return;
      }
      if (err instanceof InactiveEstablishmentError) {
        res.status(403).json({ error: 'inactive_establishment', message: err.message });
        return;
      }
      next(err instanceof Error ? err : new Error(String(err)));
    }
  };
}
