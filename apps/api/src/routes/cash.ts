// Routes Caisse — Sprint 5–6 (US-O-01 → 07).
//  - GET  /api/v1/cash/registers            : liste des caisses (SC-BO-17) ;
//  - POST /api/v1/cash/registers/:id/open    : ouverture de journée (US-O-01) ;
//  - POST /api/v1/cash/operations            : encaissement / décaissement (US-O-02/03) ;
//  - POST /api/v1/cash/operations/transfer   : transfert entre caisses (US-O-06) ;
//  - GET  /api/v1/cash/registers/:id/ops     : journal de caisse (SC-BO-18 → 20).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  listOperations,
  listRegisters,
  openRegister,
  recordCashOperation,
  transferBetweenRegisters,
  validatePendingOperation,
} from '../cash/service.js';

import { requirePermission } from './me.js';

export const cashRouter = Router();

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

// Liste des caisses — caisse.lire.
cashRouter.get('/api/v1/cash/registers', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.lire requise.' });
      return;
    }
    res.json({ registers: await listRegisters() });
  } catch (err) {
    next(err);
  }
});

// Ouverture de journée — caisse.ouvrir.
cashRouter.post('/api/v1/cash/registers/:id/open', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'ouvrir');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.ouvrir requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const fund = num(body.fund) ?? 0;
    const result = await openRegister(req.params.id, req.auth.sub, fund);
    res.json({ register: result });
  } catch (err) {
    next(err);
  }
});

// Opération de caisse (encaissement / décaissement) — caisse.encaisser.
cashRouter.post('/api/v1/cash/operations', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'encaisser');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.encaisser requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const validTypes = ['encaissement', 'decaissement', 'depot_banque', 'retrait_banque'];
    const validCategories = [
      'echeance',
      'epargne',
      'tontine',
      'caution',
      'frais',
      'credit',
      'autre',
    ];
    if (
      !str(body.registerId) ||
      !validTypes.includes(String(body.type ?? '')) ||
      !validCategories.includes(String(body.category ?? '')) ||
      num(body.amount) === undefined
    ) {
      res.status(400).json({
        error: 'bad_request',
        message: 'registerId, type, category et amount sont requis.',
      });
      return;
    }
    const result = await recordCashOperation({
      registerId: body.registerId as string,
      type: body.type as 'encaissement' | 'decaissement' | 'depot_banque' | 'retrait_banque',
      category: body.category as never,
      amount: body.amount as number,
      clientId: str(body.clientId),
      contractId: str(body.contractId),
      accountId: str(body.accountId),
      requestedBy: req.auth.sub,
      counterpartUser: str(body.counterpartUser),
      otpCode: str(body.otpCode),
    });
    res.status(201).json({ operation: result });
  } catch (err) {
    next(err);
  }
});

// Transfert entre caisses — caisse.transferer.
cashRouter.post('/api/v1/cash/operations/transfer', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'transferer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.transferer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.fromRegister) || !str(body.toRegister) || num(body.amount) === undefined) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'fromRegister, toRegister et amount sont requis.' });
      return;
    }
    const result = await transferBetweenRegisters({
      fromRegister: body.fromRegister as string,
      toRegister: body.toRegister as string,
      amount: body.amount as number,
      requestedBy: req.auth.sub,
      transportRef: str(body.transportRef),
    });
    res.status(201).json({ transfer: result });
  } catch (err) {
    next(err);
  }
});

// Validation d'une opération en attente de double validation (US-O-03) —
// 2ᵉ personne + OTP. caisse.encaisser.
cashRouter.post('/api/v1/cash/operations/:id/validate', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'encaisser');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.encaisser requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.counterpartUser) || !str(body.otpCode)) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'counterpartUser et otpCode sont requis.' });
      return;
    }
    const result = await validatePendingOperation({
      operationId: req.params.id,
      counterpartUser: body.counterpartUser as string,
      otpCode: body.otpCode as string,
    });
    res.json({ operation: result });
  } catch (err) {
    next(err);
  }
});

// Journal de caisse — caisse.lire.
cashRouter.get('/api/v1/cash/registers/:id/ops', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.lire requise.' });
      return;
    }
    res.json({ operations: await listOperations(req.params.id) });
  } catch (err) {
    next(err);
  }
});
