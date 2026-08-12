// Routes Contentieux & Radiation — Sprint 14–15 (US-O-26 → 32, US-C-39 → 45).
//  - POST /api/v1/collections/litigation            : ouvrir un dossier (J+30) ;
//  - GET  /api/v1/collections/litigation            : liste des dossiers ;
//  - GET  /api/v1/collections/litigation/:id        : détail (chronologie, frais) ;
//  - POST /api/v1/collections/litigation/:id/events : ajouter un événement ;
//  - POST /api/v1/collections/litigation/:id/costs  : ajouter des frais ;
//  - POST /api/v1/collections/reschedulings          : demander un rééchelonnement ;
//  - POST /api/v1/collections/reschedulings/:id/approve : approuver ;
//  - POST /api/v1/collections/guarantees/:id/realize : réaliser une garantie ;
//  - POST /api/v1/collections/writeoffs              : proposer une radiation ;
//  - POST /api/v1/collections/writeoffs/:id/approve  : double validation + OTP ;
//  - POST /api/v1/collections/writeoffs/:id/reject   : rejeter ;
//  - POST /api/v1/collections/writeoffs/:id/recover  : encaisser post-radiation ;
//  - POST /api/v1/collections/contracts/:id/close    : clôture contrat ;
//  - POST /api/v1/collections/clients/:id/close      : clôture relation ;
//  - GET  /api/v1/collections/clients/:id/history    : historique client ;
//  - GET  /api/v1/collections/kpis                   : KPIs recouvrement (PAR).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  addLitigationCost,
  addLitigationEvent,
  approveRescheduling,
  approveWriteOff,
  closeClientRelation,
  closeContract,
  collectionKpis,
  getClientHistory,
  getLitigationCase,
  listLitigationCases,
  listWriteOffs,
  openLitigationCase,
  proposeWriteOff,
  realizeGuarantee,
  recordPostWriteoffRecovery,
  rejectWriteOff,
  requestRescheduling,
} from '../collections/litigation.js';

import { requirePermission } from './me.js';

export const litigationRouter = Router();

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function checkPermission(sub: string, module: string, action: string): Promise<boolean> {
  return requirePermission(sub, module, action);
}

// --- Contentieux -----------------------------------------------------------

// Ouvrir un dossier (US-O-26) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/litigation', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.contractId)) {
      res.status(400).json({ error: 'bad_request', message: 'contractId est requis.' });
      return;
    }
    const result = await openLitigationCase(
      body.contractId as string,
      req.auth.sub,
      num(body.openingCost) ?? 0
    );
    res.status(201).json({ case: result });
  } catch (err) {
    next(err);
  }
});

// Liste des dossiers (US-O-29) — recouvrement.lire.
litigationRouter.get('/api/v1/collections/litigation', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.lire requise.' });
      return;
    }
    res.json({ cases: await listLitigationCases() });
  } catch (err) {
    next(err);
  }
});

// Détail d'un dossier (chronologie + frais) — recouvrement.lire.
litigationRouter.get('/api/v1/collections/litigation/:id', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.lire requise.' });
      return;
    }
    res.json({ case: await getLitigationCase(req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Événement de chronologie (US-O-29) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/litigation/:id/events', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.eventType)) {
      res.status(400).json({ error: 'bad_request', message: 'eventType est requis.' });
      return;
    }
    const result = await addLitigationEvent(
      req.params.id,
      {
        eventType: body.eventType as string,
        description: str(body.description),
        amount: num(body.amount),
      },
      req.auth.sub
    );
    res.status(201).json({ event: result });
  } catch (err) {
    next(err);
  }
});

// Frais contentieux (US-O-29) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/litigation/:id/costs', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.costType) || num(body.amount) == null) {
      res.status(400).json({ error: 'bad_request', message: 'costType et amount sont requis.' });
      return;
    }
    const result = await addLitigationCost(
      req.params.id,
      {
        costType: body.costType as string,
        amount: body.amount as number,
        imputation: body.imputation === 'imf' ? 'imf' : 'client',
      },
      req.auth.sub
    );
    res.status(201).json({ cost: result });
  } catch (err) {
    next(err);
  }
});

// --- Rééchelonnement --------------------------------------------------------

// Demander un rééchelonnement (US-O-27) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/reschedulings', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.contractId) || num(body.downPayment) == null) {
      res.status(400).json({ error: 'bad_request', message: 'contractId et downPayment sont requis.' });
      return;
    }
    const result = await requestRescheduling(body.contractId as string, {
      downPayment: body.downPayment as number,
      requestedBy: req.auth.sub,
    });
    res.status(201).json({ rescheduling: result });
  } catch (err) {
    next(err);
  }
});

// Approuver un rééchelonnement (US-O-27) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/reschedulings/:id/approve', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const result = await approveRescheduling(req.params.id, req.auth.sub);
    res.json({ rescheduling: result });
  } catch (err) {
    next(err);
  }
});

// --- Garanties --------------------------------------------------------------

// Réaliser une garantie (US-O-30) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/guarantees/:id/realize', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (num(body.disposalValue) == null) {
      res.status(400).json({ error: 'bad_request', message: 'disposalValue est requis.' });
      return;
    }
    const result = await realizeGuarantee(req.params.id, {
      disposalValue: body.disposalValue as number,
      soldTo: str(body.soldTo),
      realizedBy: req.auth.sub,
    });
    res.json({ guarantee: result });
  } catch (err) {
    next(err);
  }
});

// --- Radiation --------------------------------------------------------------

// Proposer une radiation (US-O-31) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/writeoffs', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.contractId) || num(body.amount) == null || !str(body.reason)) {
      res.status(400).json({ error: 'bad_request', message: 'contractId, amount et reason sont requis.' });
      return;
    }
    const result = await proposeWriteOff(body.contractId as string, {
      amount: body.amount as number,
      reason: body.reason as string,
      proposedBy: req.auth.sub,
    });
    res.status(201).json({ writeoff: result });
  } catch (err) {
    next(err);
  }
});

// Double validation + OTP (US-O-31) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/writeoffs/:id/approve', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.secondApprover) || !str(body.otpCode)) {
      res.status(400).json({ error: 'bad_request', message: 'secondApprover et otpCode sont requis.' });
      return;
    }
    const result = await approveWriteOff(req.params.id, {
      approvedBy: req.auth.sub,
      secondApprover: body.secondApprover as string,
      otpCode: body.otpCode as string,
    });
    res.json({ writeoff: result });
  } catch (err) {
    next(err);
  }
});

// Rejeter une proposition (US-O-31) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/writeoffs/:id/reject', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.reason)) {
      res.status(400).json({ error: 'bad_request', message: 'reason est requis.' });
      return;
    }
    const result = await rejectWriteOff(req.params.id, req.auth.sub, body.reason as string);
    res.json({ writeoff: result });
  } catch (err) {
    next(err);
  }
});

// Encaissement post-radiation (US-O-32) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/writeoffs/:id/recover', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (num(body.amount) == null) {
      res.status(400).json({ error: 'bad_request', message: 'amount est requis.' });
      return;
    }
    const result = await recordPostWriteoffRecovery(req.params.id, {
      amount: body.amount as number,
      receivedBy: req.auth.sub,
    });
    res.json({ writeoff: result });
  } catch (err) {
    next(err);
  }
});

// Liste des radiations — recouvrement.lire.
litigationRouter.get('/api/v1/collections/writeoffs', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.lire requise.' });
      return;
    }
    res.json({ writeoffs: await listWriteOffs() });
  } catch (err) {
    next(err);
  }
});

// --- Fin de cycle (SP15-T1, US-C-43 → 45) ------------------------------------

// Clôture du contrat + libération des garanties — recouvrement.executer.
litigationRouter.post('/api/v1/collections/contracts/:id/close', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const result = await closeContract(req.params.id, req.auth.sub);
    res.json({ contract: result });
  } catch (err) {
    next(err);
  }
});

// Clôture de la relation (purge KYC 5 ans, US-C-45) — recouvrement.executer.
litigationRouter.post('/api/v1/collections/clients/:id/close', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'executer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.executer requise.' });
      return;
    }
    const result = await closeClientRelation(req.params.id, req.auth.sub);
    res.json({ client: result });
  } catch (err) {
    next(err);
  }
});

// Historique client (US-C-44) — recouvrement.lire.
litigationRouter.get('/api/v1/collections/clients/:id/history', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.lire requise.' });
      return;
    }
    res.json({ history: await getClientHistory(req.params.id) });
  } catch (err) {
    next(err);
  }
});

// --- KPIs recouvrement (US-O-33) ----------------------------------------------

// PAR 30/90 + taux de recouvrement — recouvrement.lire.
litigationRouter.get('/api/v1/collections/kpis', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'recouvrement', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission recouvrement.lire requise.' });
      return;
    }
    res.json({ kpis: await collectionKpis() });
  } catch (err) {
    next(err);
  }
});
