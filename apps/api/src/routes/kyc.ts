// Routes KYC — parcours Clients & KYC (Sprint 3–4, US-C-01 → 07).
//  - POST /api/v1/prospects        : inscription en ligne (US-C-01/03/04) ;
//  - POST /api/v1/clients/:id/docs  : ajout de pièce (US-C-02) ;
//  - POST /api/v1/clients/:id/kyc   : décision agent (US-C-05 → 07).
// La plupart nécessitent un jeton ; l'inscription en ligne est publique
// (un prospect n'a pas encore de compte — le contrôle se fait sur le RLS).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  addClientDocument,
  decideKyc,
  registerProspect,
  type KycDecision,
} from '../kyc/service.js';

import { requirePermission } from './me.js';

export const kycRouter = Router();

function stringParam(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function stringOptional(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

// Inscription en ligne — publique (US-C-01). Un téléphone déjà enregistré
// renvoie 409 (contrainte UNIQUE(tenant_id, phone) — récupération de compte).
kycRouter.post('/api/v1/prospects', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!stringParam(body.firstName) || !stringParam(body.lastName) || !stringParam(body.phone)) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'firstName, lastName et phone sont requis.' });
      return;
    }
    const result = await registerProspect({
      firstName: body.firstName,
      lastName: body.lastName,
      phone: body.phone,
      email: stringOptional(body.email),
      zone: stringOptional(body.zone),
      onboardingChannel: body.onboardingChannel === 'en_ligne' ? 'en_ligne' : undefined,
    });
    res.status(201).json({ prospect: result });
  } catch (err) {
    if (err instanceof Error && err.message.includes('duplicate')) {
      res.status(409).json({ error: 'conflict', message: 'Téléphone déjà enregistré.' });
      return;
    }
    next(err);
  }
});

// Ajout d'une pièce d'identité (US-C-02) — agent/caissier (clients.creer).
kycRouter.post('/api/v1/clients/:id/docs', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'clients', 'creer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission clients.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!stringParam(body.storageRef) || !stringParam(body.documentType)) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'documentType et storageRef sont requis.' });
      return;
    }
    const result = await addClientDocument({
      clientId: req.params.id,
      documentType: body.documentType as never,
      storageRef: body.storageRef,
      ocrData:
        body.ocrData && typeof body.ocrData === 'object'
          ? (body.ocrData as Record<string, unknown>)
          : undefined,
      validUntil: stringOptional(body.validUntil),
    });
    res.status(201).json({ document: result });
  } catch (err) {
    next(err);
  }
});

// Décision KYC de l'agent (US-C-05 → 07) — clients.approuver.
kycRouter.post('/api/v1/clients/:id/kyc', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await requirePermission(req.auth.sub, 'clients', 'approuver');
    if (!allowed) {
      res
        .status(403)
        .json({ error: 'forbidden', message: 'Permission clients.approuver requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const decision = body.decision;
    if (decision !== 'valide' && decision !== 'pieces_demandees' && decision !== 'refuse') {
      res.status(400).json({
        error: 'bad_request',
        message: 'decision invalide (valide | pieces_demandees | refuse).',
      });
      return;
    }
    const result = await decideKyc({
      clientId: req.params.id,
      decision: decision as KycDecision,
      motif: stringOptional(body.motif),
    });
    res.json({ client: result });
  } catch (err) {
    next(err);
  }
});
