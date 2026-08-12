// Routes Crédits — Sprint 5–6 (US-C-12 → 28).
//  - POST /api/v1/credits/simulate            : simulation (US-C-12) ;
//  - POST /api/v1/credits/applications        : dépôt de demande (US-C-13) ;
//  - GET  /api/v1/credits/applications        : file des demandes ;
//  - POST /api/v1/credits/applications/:id/evaluate : évaluation (US-C-18/19) ;
//  - POST /api/v1/credits/applications/:id/vote     : vote comité (US-C-21) ;
//  - POST /api/v1/credits/applications/:id/decide   : décision + OTP (US-C-20) ;
//  - POST /api/v1/credits/applications/:id/grant    : octroi (US-C-25) ;
//  - POST /api/v1/credits/:id/disburse              : décaissement (US-C-26→28).
// Le module OTP `requestOtp` reste exposé par auth (US-C-20 : la 2ᵉ personne
// reçoit son code avant `decide`).
import { desc, eq, sql } from 'drizzle-orm';
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  createContractAndSchedule,
  decideApplication,
  disburseCredit,
  evaluateApplication,
  registerGuarantee,
  simulateCredit,
  submitApplication,
  voteInCommittee,
} from '../credits/service.js';
import { getDb } from '../db/context.js';
import { clients, loanApplications, products } from '../db/schema.js';

import { requirePermission } from './me.js';

export const creditsRouter = Router();

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

// Simulation — publique comme la simu d'un prospect non connecté (US-C-12).
creditsRouter.post('/api/v1/credits/simulate', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const productId = str(body.productId);
    const amount = num(body.amount);
    const duration = num(body.duration);
    if (!productId || !amount || !duration) {
      res.status(400).json({
        error: 'bad_request',
        message: 'productId, amount et duration sont requis.',
      });
      return;
    }
    const result = await simulateCredit({ productId, amount, duration });
    res.json({ simulation: result });
  } catch (err) {
    next(err);
  }
});

// Dépôt de demande (US-C-13) — client connecté (espace client) ou agent.
creditsRouter.post('/api/v1/credits/applications', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'creer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.clientId) || !str(body.productId) || !num(body.amount) || !num(body.duration)) {
      res.status(400).json({
        error: 'bad_request',
        message: 'clientId, productId, amount et duration sont requis.',
      });
      return;
    }
    const result = await submitApplication({
      clientId: str(body.clientId) ?? '',
      productId: str(body.productId) ?? '',
      amount: num(body.amount) ?? 0,
      duration: num(body.duration) ?? 0,
      consentVersion: str(body.consentVersion) ?? 'v1',
    });
    res.status(201).json({ application: result });
  } catch (err) {
    next(err);
  }
});

// File des demandes (SC-BO-09) — credits.lire.
creditsRouter.get('/api/v1/credits/applications', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.lire requise.' });
      return;
    }
    const db = getDb();
    const rows = await db
      .select({
        id: loanApplications.id,
        status: loanApplications.status,
        amount: loanApplications.amountRequested,
        duration: loanApplications.duration,
        submittedAt: loanApplications.submittedAt,
        clientName: sql`${clients.firstName} || ' ' || ${clients.lastName}`,
        productName: products.name,
      })
      .from(loanApplications)
      .leftJoin(clients, eq(clients.id, loanApplications.clientId))
      .leftJoin(products, eq(products.id, loanApplications.productId))
      .orderBy(desc(loanApplications.submittedAt));
    res.json({ applications: rows });
  } catch (err) {
    next(err);
  }
});

// Évaluation (US-C-18/19) — credits.evaluer.
creditsRouter.post('/api/v1/credits/applications/:id/evaluate', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'evaluer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.evaluer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (num(body.monthlyIncome) === undefined || num(body.monthlyExpenses) === undefined) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'monthlyIncome et monthlyExpenses sont requis.' });
      return;
    }
    const recommendation = str(body.recommendation);
    const result = await evaluateApplication({
      applicationId: req.params.id,
      monthlyIncome: num(body.monthlyIncome) ?? 0,
      monthlyExpenses: num(body.monthlyExpenses) ?? 0,
      fiveC:
        body.fiveC && typeof body.fiveC === 'object' ? (body.fiveC as Record<string, unknown>) : {},
      recommendation:
        recommendation === 'favorable' || recommendation === 'defavorable' ? recommendation : 'reserve',
      justification: str(body.justification),
    });
    res.json({ evaluation: result });
  } catch (err) {
    next(err);
  }
});

// Vote comité (US-C-21) — credits.decider.
creditsRouter.post('/api/v1/credits/applications/:id/vote', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'decider');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.decider requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (body.vote !== 'pour' && body.vote !== 'contre' && body.vote !== 'abstention') {
      res.status(400).json({
        error: 'bad_request',
        message: 'vote invalide (pour | contre | abstention).',
      });
      return;
    }
    const vote = str(body.vote) as 'pour' | 'contre' | 'abstention';
    const result = await voteInCommittee(req.params.id, req.auth.sub, vote, str(body.comment));
    res.status(201).json({ vote: result });
  } catch (err) {
    next(err);
  }
});

// Décision finale — double validation + OTP (US-C-20) — credits.decider.
creditsRouter.post('/api/v1/credits/applications/:id/decide', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'decider');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.decider requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      !str(body.approvedBy) ||
      !str(body.otpCode) ||
      (body.decision !== 'approuvee' && body.decision !== 'refusee' && body.decision !== 'complements')
    ) {
      res.status(400).json({
        error: 'bad_request',
        message: 'approvedBy, otpCode et decision (approuvee|refusee|complements) sont requis.',
      });
      return;
    }
    const result = await decideApplication({
      applicationId: req.params.id,
      decidedBy: req.auth.sub,
      approvedBy: str(body.approvedBy) ?? '',
      otpCode: str(body.otpCode) ?? '',
      decision: str(body.decision) as 'approuvee' | 'refusee' | 'complements',
    });
    res.json({ application: result });
  } catch (err) {
    next(err);
  }
});

// Enregistrement d'une garantie (US-C-18) — credits.octroyer.
creditsRouter.post('/api/v1/credits/guarantees', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'octroyer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.octroyer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      !str(body.contractId) ||
      (body.type !== 'caution' &&
        body.type !== 'nantissement' &&
        body.type !== 'hypotheque' &&
        body.type !== 'epargne_garantie') ||
      num(body.valuation) === undefined
    ) {
      res.status(400).json({
        error: 'bad_request',
        message: 'contractId, type (caution|nantissement|hypotheque|epargne_garantie) et valuation sont requis.',
      });
      return;
    }
    const result = await registerGuarantee({
      applicationId: '',
      contractId: str(body.contractId) ?? '',
      type: str(body.type) as 'caution' | 'nantissement' | 'hypotheque' | 'epargne_garantie',
      description: str(body.description),
      valuation: num(body.valuation) ?? 0,
    });
    res.status(201).json({ guarantee: result });
  } catch (err) {
    next(err);
  }
});

// Octroi : contrat + échéancier (US-C-25) — credits.octroyer.
creditsRouter.post('/api/v1/credits/applications/:id/grant', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'octroyer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.octroyer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.structureId)) {
      res.status(400).json({ error: 'bad_request', message: 'structureId est requis.' });
      return;
    }
    const contractNo = str(body.contractNo) ?? `CT-${Date.now()}`;
    const result = await createContractAndSchedule({
      applicationId: req.params.id,
      structureId: body.structureId as string,
      contractNo,
      generatedBy: req.auth.sub,
    });
    res.status(201).json({ contract: result });
  } catch (err) {
    next(err);
  }
});

// Décaissement (US-C-26 → 28) — caisse.encaisser / credits.octroyer.
creditsRouter.post('/api/v1/credits/:id/disburse', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'credits', 'octroyer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission credits.octroyer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      (body.channel !== 'guichet' && body.channel !== 'mobile_money') ||
      !str(body.otpCode)
    ) {
      res.status(400).json({
        error: 'bad_request',
        message: 'channel (guichet|mobile_money) et otpCode sont requis.',
      });
      return;
    }
    const result = await disburseCredit({
      contractId: req.params.id,
      channel: body.channel === 'mobile_money' ? 'mobile_money' : 'guichet',
      registerId: str(body.registerId),
      otpCode: str(body.otpCode) ?? '',
      requestedBy: req.auth.sub,
    });
    res.status(201).json({ disbursement: result });
  } catch (err) {
    next(err);
  }
});
