// Routes Remboursements — Sprint 7–8 (US-C-29 → 36, US-C-39).
//  - POST /api/v1/repayments                : encaissement / paiement (US-C-30→32) ;
//  - GET  /api/v1/repayments/:id/quote-early : solde d'anticipation (US-C-33) ;
//  - POST /api/v1/repayments/:id/early      : anticipation partielle (US-C-33) ;
//  - POST /api/v1/repayments/:id/moratorium : moratoire (US-C-34) ;
//  - POST /api/v1/savings/deposit           : dépôt d'épargne (US-C-35) ;
//  - POST /api/v1/savings/transfer          : transfert interne (US-C-36) ;
//  - POST /api/v1/repayments/:id/rescheduling : rééchelonnement (US-C-39).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  depositSavings,
  internalTransfer,
  partialEarlyRepayment,
  quoteEarlyRepayment,
  recordRepayment,
  requestMoratorium,
  requestRescheduling,
} from '../repayments/service.js';

import { requirePermission } from './me.js';

export const repaymentsRouter = Router();

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

// Encaissement d'un paiement (US-C-32) — caisse.encaisser.
repaymentsRouter.post('/api/v1/repayments', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'caisse', 'encaisser');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission caisse.encaisser requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.contractId) || num(body.amount) === undefined || !str(body.channel)) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'contractId, amount et channel sont requis.' });
      return;
    }
    const result = await recordRepayment({
      contractId: body.contractId as string,
      amount: num(body.amount) ?? 0,
      channel: body.channel as 'guichet' | 'mobile_money' | 'carte' | 'virement' | 'hors_ligne',
      registerId: str(body.registerId),
      excessAllocation:
        body.excessAllocation === 'compte_attente' ? 'compte_attente' : 'echeances_suivantes',
      clientUuid: str(body.clientUuid),
      requestedBy: req.auth.sub,
      otpCode: str(body.otpCode),
      counterpartUser: str(body.counterpartUser),
    });
    res.status(201).json({ repayment: result });
  } catch (err) {
    next(err);
  }
});

// Solde d'anticipation (US-C-33) — credits.lire.
repaymentsRouter.get('/api/v1/repayments/:id/quote-early', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.lire requise.' });
      return;
    }
    res.json({ quote: await quoteEarlyRepayment(req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Anticipation partielle (US-C-33) — credits.octroyer.
repaymentsRouter.post('/api/v1/repayments/:id/early', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'octroyer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.octroyer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (num(body.amount) === undefined) {
      res.status(400).json({ error: 'bad_request', message: 'amount est requis.' });
      return;
    }
    const result = await partialEarlyRepayment(
      req.params.id,
      num(body.amount) ?? 0,
      req.auth.sub
    );
    res.status(201).json({ repayment: result });
  } catch (err) {
    next(err);
  }
});

// Moratoire (US-C-34) — credits.octroyer.
repaymentsRouter.post('/api/v1/repayments/:id/moratorium', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'octroyer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.octroyer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const months = num(body.months) ?? 1;
    const result = await requestMoratorium({
      contractId: req.params.id,
      requestedBy: req.auth.sub,
      months,
      reason: str(body.reason) ?? '',
    });
    res.status(201).json({ moratorium: result });
  } catch (err) {
    next(err);
  }
});

// Dépôt d'épargne (US-C-35) — caisse.encaisser.
repaymentsRouter.post('/api/v1/savings/deposit', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'epargne', 'creer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission epargne.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.accountId) || num(body.amount) === undefined) {
      res.status(400).json({ error: 'bad_request', message: 'accountId et amount sont requis.' });
      return;
    }
    const result = await depositSavings({
      accountId: body.accountId as string,
      amount: num(body.amount) ?? 0,
      channel: body.channel as 'guichet' | 'mobile_money' | 'carte' | 'virement',
      requestedBy: req.auth.sub,
      registerId: str(body.registerId),
    });
    res.status(201).json({ deposit: result });
  } catch (err) {
    next(err);
  }
});

// Transfert interne (US-C-36) — epargne.executer.
repaymentsRouter.post('/api/v1/savings/transfer', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'epargne', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission epargne.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      !str(body.fromAccountId) ||
      !str(body.toAccountId) ||
      num(body.amount) === undefined ||
      num(body.fee) === undefined
    ) {
      res.status(400).json({
        error: 'bad_request',
        message: 'fromAccountId, toAccountId, amount et fee sont requis.',
      });
      return;
    }
    const result = await internalTransfer({
      fromAccountId: body.fromAccountId as string,
      toAccountId: body.toAccountId as string,
      amount: num(body.amount) ?? 0,
      fee: num(body.fee) ?? 0,
      requestedBy: req.auth.sub,
    });
    res.status(201).json({ transfer: result });
  } catch (err) {
    next(err);
  }
});

// Rééchelonnement (US-C-39) — credits.decider.
repaymentsRouter.post('/api/v1/repayments/:id/rescheduling', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'decider');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.decider requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = await requestRescheduling({
      contractId: req.params.id,
      requestedBy: req.auth.sub,
      downPayment: num(body.downPayment) ?? 0,
      months: num(body.months) ?? 1,
    });
    res.status(201).json({ rescheduling: result });
  } catch (err) {
    next(err);
  }
});
