// Routes Intégrations (SP17 — US-P-08, integrations.md §7) :
//  - GET  /api/v1/integrations/providers    : catalogue des fournisseurs ;
//  - GET  /api/v1/integrations              : configs du tenant (sans secrets) ;
//  - POST /api/v1/integrations              : configurer (sandbox par défaut) ;
//  - POST /api/v1/integrations/:id/test     : tester en sandbox (validation) ;
//  - POST /api/v1/integrations/:id/activate : mise en production (test requis) ;
//  - POST /api/v1/integrations/:id/suspend  : suspension.
// Gate : parametrage.configurer (configurateur opérateur), lire → parametrage.lire.
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  activateIntegration,
  configureIntegration,
  listIntegrations,
  listProviders,
  suspendIntegration,
  testSandboxIntegration,
} from '../integrations/service.js';

import { requirePermission } from './me.js';

export const integrationsRouter = Router();

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

// Catalogue des fournisseurs — parametrage.lire.
integrationsRouter.get('/api/v1/integrations/providers', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'parametrage', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission parametrage.lire requise.' });
      return;
    }
    res.json({ providers: await listProviders() });
  } catch (err) {
    next(err);
  }
});

// Configs du tenant — parametrage.lire.
integrationsRouter.get('/api/v1/integrations', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'parametrage', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission parametrage.lire requise.' });
      return;
    }
    res.json({ integrations: await listIntegrations() });
  } catch (err) {
    next(err);
  }
});

// Configurer une intégration (sandbox par défaut) — parametrage.configurer.
integrationsRouter.post('/api/v1/integrations', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'parametrage', 'configurer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission parametrage.configurer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const providerCode = str(body.providerCode);
    if (!providerCode) {
      res.status(400).json({ error: 'bad_request', message: 'providerCode est requis.' });
      return;
    }
    const integration = await configureIntegration(req.auth.sub, {
      providerCode,
      environment: body.environment === 'production' ? 'production' : 'sandbox',
      credentials:
        typeof body.credentials === 'object' && body.credentials !== null
          ? (body.credentials as Record<string, unknown>)
          : {},
      merchantCode: str(body.merchantCode),
      thresholds:
        typeof body.thresholds === 'object' && body.thresholds !== null
          ? (body.thresholds as Record<string, unknown>)
          : undefined,
      fees:
        typeof body.fees === 'object' && body.fees !== null
          ? (body.fees as Record<string, unknown>)
          : undefined,
    });
    res.status(201).json({ integration });
  } catch (err) {
    next(err);
  }
});

// Test sandbox — parametrage.configurer.
integrationsRouter.post('/api/v1/integrations/:id/test', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'parametrage', 'configurer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission parametrage.configurer requise.' });
      return;
    }
    res.json({ integration: await testSandboxIntegration(req.auth.sub, req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Activation production (test sandbox requis) — parametrage.configurer.
integrationsRouter.post('/api/v1/integrations/:id/activate', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'parametrage', 'configurer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission parametrage.configurer requise.' });
      return;
    }
    res.json({ integration: await activateIntegration(req.auth.sub, req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Suspension — parametrage.configurer.
integrationsRouter.post('/api/v1/integrations/:id/suspend', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'parametrage', 'configurer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission parametrage.configurer requise.' });
      return;
    }
    res.json({ integration: await suspendIntegration(req.auth.sub, req.params.id) });
  } catch (err) {
    next(err);
  }
});
