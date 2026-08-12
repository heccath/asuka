// Routes console plateforme — onboarding opérateur (SP16, US-P-01 → 06).
//  - POST   /api/v1/platform/tenants            : créer un tenant (US-P-01) ;
//  - GET    /api/v1/platform/tenants            : liste des tenants ;
//  - GET    /api/v1/platform/tenants/:id        : détail (structures, wizard, produits) ;
//  - PUT    /api/v1/platform/tenants/:id/status : essai → actif/suspendu/sortie (US-P-09) ;
//  - GET    /api/v1/platform/tenants/:id/wizard : étapes du wizard (US-P-02) ;
//  - PUT    /api/v1/platform/tenants/:id/wizard/:stepKey : progression d'une étape.
//
// Gate : compte « plateforme » (claim lvl du jeton — user_level). Les fonctions
// SQL SECURITY DEFINER re-vérifient l'autorisation (app_platform_is_superadmin)
// et la permission parametrage.configurer pour le wizard self-service (US-P-02).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  createTenant,
  getTenant,
  listTenants,
  PlatformError,
  updateTenantStatus,
  wizardList,
  wizardUpsert,
  type WizardStepStatus,
} from '../platform/onboarding.js';
import {
  closeSupportSession,
  listSupportSessions,
  openSupportSession,
  supervision,
  tenantHealth,
} from '../platform/supervision.js';

export const platformRouter = Router();

const STEP_KEYS = new Set([
  'identite_localisation',
  'devises_langues',
  'structure_organisationnelle',
  'profils_roles',
  'catalogue_produits',
  'parametres_financiers',
  'integrations',
  'branding',
  'utilisateurs_initiaux',
  'import_donnees',
]);

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

// Gate : compte plateforme (les fonctions SQL re-vérifient en profondeur).
function requirePlatform(req: { auth?: { lvl?: string; sub: string } }): string {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  if (req.auth.lvl !== 'plateforme') {
    throw new PlatformError('Accès console plateforme requis.', 403, 'forbidden');
  }
  return req.auth.sub;
}

// Création d'un tenant (US-P-01) — super admin plateforme.
platformRouter.post('/api/v1/platform/tenants', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const code = str(body.code);
    const name = str(body.name);
    const country = str(body.country);
    const currency = str(body.currency);
    const adminEmail = str(body.adminEmail);
    const adminPassword = str(body.adminPassword);
    const config =
      typeof body.config === 'object' && body.config !== null
        ? (body.config as Record<string, unknown>)
        : {};

    if (!code || !name || !country || !currency || !adminEmail || !adminPassword) {
      res.status(400).json({
        error: 'bad_request',
        message:
          'code, name, country, currency, adminEmail et adminPassword sont requis.',
      });
      return;
    }
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(code)) {
      res.status(400).json({
        error: 'bad_request',
        message: 'code : 2 à 20 caractères alphanumériques (tiret/souligné autorisés).',
      });
      return;
    }
    if (!/^[A-Za-z]{2}$/.test(country)) {
      res.status(400).json({ error: 'bad_request', message: 'country : ISO 3166 (2 lettres).' });
      return;
    }
    if (!/^[A-Za-z]{3}$/.test(currency)) {
      res.status(400).json({ error: 'bad_request', message: 'currency : ISO 4217 (3 lettres).' });
      return;
    }

    const tenant = await createTenant(userId, {
      code,
      name,
      country,
      currency,
      adminEmail,
      adminPassword,
      config,
    });
    res.status(201).json({ tenant });
  } catch (err) {
    next(err);
  }
});

// Liste des tenants (console plateforme).
platformRouter.get('/api/v1/platform/tenants', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    res.json({ tenants: await listTenants(userId) });
  } catch (err) {
    next(err);
  }
});

// Détail d'un tenant (structures, wizard, produits).
platformRouter.get('/api/v1/platform/tenants/:id', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    const tenant = await getTenant(userId, req.params.id);
    res.json({ tenant });
  } catch (err) {
    next(err);
  }
});

// Changement de statut (US-P-09 : activation, suspension, sortie).
platformRouter.put('/api/v1/platform/tenants/:id/status', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = body.status;
    if (!['essai', 'actif', 'suspendu', 'sortie'].includes(status as string)) {
      res.status(400).json({
        error: 'bad_request',
        message: 'status : essai | actif | suspendu | sortie.',
      });
      return;
    }
    const tenant = await updateTenantStatus(
      userId,
      req.params.id,
      status as 'essai' | 'actif' | 'suspendu' | 'sortie'
    );
    res.json({ tenant });
  } catch (err) {
    next(err);
  }
});

// Étapes du wizard (US-P-02 — super admin plateforme ou opérateur self-service).
platformRouter.get('/api/v1/platform/tenants/:id/wizard', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    res.json({ steps: await wizardList(req.auth.sub, req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Progression d'une étape du wizard (upsert, reprenable).
platformRouter.put('/api/v1/platform/tenants/:id/wizard/:stepKey', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const stepKey = req.params.stepKey;
    if (!STEP_KEYS.has(stepKey)) {
      res.status(400).json({
        error: 'bad_request',
        message: `stepKey inconnu : ${stepKey} (10 étapes, multi-tenant.md §3.2).`,
      });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = body.status;
    if (!['a_faire', 'en_cours', 'fait'].includes(status as string)) {
      res.status(400).json({
        error: 'bad_request',
        message: 'status : a_faire | en_cours | fait.',
      });
      return;
    }
    const data =
      typeof body.data === 'object' && body.data !== null
        ? (body.data as Record<string, unknown>)
        : {};
    const step = await wizardUpsert(
      req.auth.sub,
      req.params.id,
      stepKey,
      status as WizardStepStatus,
      data
    );
    res.json({ step });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Supervision & support (SP20 — US-P-25/26, SP20-T3)
// ---------------------------------------------------------------------------

// KPI par opérateur (compteurs — jamais les données métier des clients).
platformRouter.get('/api/v1/platform/supervision', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    res.json({ tenants: await supervision(userId) });
  } catch (err) {
    next(err);
  }
});

// Santé détaillée d'un tenant (monitoring SP20-T3).
platformRouter.get('/api/v1/platform/tenants/:id/health', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    res.json({ health: await tenantHealth(userId, req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Ouverture d'une session support (US-P-26) — limitée, temporaire, tracée.
platformRouter.post('/api/v1/platform/support-sessions', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tenantId = typeof body.tenantId === 'string' ? body.tenantId : undefined;
    const reason = typeof body.reason === 'string' ? body.reason : undefined;
    const durationMinutes =
      typeof body.durationMinutes === 'number' ? body.durationMinutes : undefined;
    const session = await openSupportSession(userId, {
      tenantId: tenantId ?? '',
      reason: reason ?? '',
      durationMinutes,
    });
    res.status(201).json({ session });
  } catch (err) {
    next(err);
  }
});

// Clôture d'une session support active.
platformRouter.post('/api/v1/platform/support-sessions/:id/close', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    res.json({ session: await closeSupportSession(userId, req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Liste des sessions support (optionnellement par tenant).
platformRouter.get('/api/v1/platform/support-sessions', async (req, res, next) => {
  try {
    const userId = requirePlatform(req);
    const tenantId = typeof req.query.tenantId === 'string' ? req.query.tenantId : undefined;
    res.json({ sessions: await listSupportSessions(userId, tenantId) });
  } catch (err) {
    next(err);
  }
});
