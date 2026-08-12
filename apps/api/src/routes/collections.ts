// Routes Recouvrement & clôture — Sprint 7–8 (US-O-08 → 11, US-O-24/25,
// US-C-37/38).
//  - POST /api/v1/collections/scan          : scan des impayés (US-C-37) ;
//  - GET  /api/v1/collections/arrears       : file des impayés (US-O-24) ;
//  - POST /api/v1/collections/actions       : exécuter une relance (US-O-25) ;
//  - POST /api/v1/cash/closures             : soumettre une clôture (US-O-08/09) ;
//  - POST /api/v1/cash/closures/:id/validate : valider (superviseur + OTP, US-O-10).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import { submitClosure, validateClosure } from '../cash/service.js';
import { executeCollectionAction, listArrears, scanArrears } from '../collections/service.js';

import { requirePermission } from './me.js';

export const collectionsRouter = Router();

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

// Scan des impayés (US-C-37) — recouvrement.executer.
collectionsRouter.post('/api/v1/collections/scan', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res
        .status(403)
        .json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const result = await scanArrears();
    res.json({ arrears: result });
  } catch (err) {
    next(err);
  }
});

// File des impayés (US-O-24) — recouvrement.lire.
collectionsRouter.get('/api/v1/collections/arrears', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'recouvrement', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.lire requise.' });
      return;
    }
    res.json({ arrears: await listArrears() });
  } catch (err) {
    next(err);
  }
});

// Exécuter une relance (US-O-25) — recouvrement.executer.
collectionsRouter.post('/api/v1/collections/actions', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res
        .status(403)
        .json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.arrearId) || !str(body.actionType)) {
      res.status(400).json({ error: 'bad_request', message: 'arrearId et actionType sont requis.' });
      return;
    }
    const result = await executeCollectionAction({
      arrearId: body.arrearId as string,
      actionType: body.actionType as never,
      executedBy: req.auth.sub,
      result: str(body.result),
      channelRef: str(body.channelRef),
    });
    res.status(201).json({ action: result });
  } catch (err) {
    next(err);
  }
});

// Soumettre une clôture (US-O-08/09) — caisse.cloturer.
collectionsRouter.post('/api/v1/cash/closures', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'cloturer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.cloturer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.registerId) || !Array.isArray(body.counts)) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'registerId et counts (coupures) sont requis.' });
      return;
    }
    const counts = (body.counts as { denomination?: unknown; quantity?: unknown }[])
      .filter(c => num(c.denomination) !== undefined && num(c.quantity) !== undefined)
      .map(c => ({ denomination: num(c.denomination) ?? 0, quantity: num(c.quantity) ?? 0 }));
    const result = await submitClosure({
      registerId: body.registerId as string,
      counts,
      requestedBy: req.auth.sub,
    });
    res.status(201).json({ closure: result });
  } catch (err) {
    next(err);
  }
});

// Valider une clôture (superviseur + OTP si écart, US-O-10) — caisse.cloturer.
collectionsRouter.post('/api/v1/cash/closures/:id/validate', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'cloturer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.cloturer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.otpCode)) {
      res.status(400).json({ error: 'bad_request', message: 'otpCode est requis.' });
      return;
    }
    const result = await validateClosure(
      req.params.id,
      req.auth.sub,
      body.otpCode as string
    );
    res.json({ closure: result });
  } catch (err) {
    next(err);
  }
});
