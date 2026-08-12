// Routes Portail self-service opérateur (SP18 — US-P-12 → 14, 17, 18) :
//  - GET  /api/v1/portal                    : vue opérateur (état + KPI) ;
//  - PATCH /api/v1/portal/branding          : branding (US-P-13) ;
//  - PATCH /api/v1/portal/settings          : paramètres (devises, langues) ;
//  - GET  /api/v1/portal/flags              : feature flags (US-P-17) ;
//  - PUT  /api/v1/portal/flags/:key         : activer/désactiver un flag ;
//  - GET  /api/v1/portal/users              : liste des utilisateurs (US-P-12) ;
//  - POST /api/v1/portal/users              : création avec rôles ;
//  - PATCH /api/v1/portal/users/:id/status  : désactivation/réactivation.
// Gates : branding/settings/flags → parametrage.configurer ; utilisateurs →
// utilisateurs.lire (lecture) / utilisateurs.configurer (écriture).
import { Router, type Request, type Response } from 'express';

import { AuthError } from '../auth/errors.js';
import { HttpError } from '../http-errors.js';
import {
  createUser,
  getPortal,
  listFeatureFlags,
  listUsers,
  setFeatureFlag,
  setUserStatus,
  updateBranding,
  updateSettings,
  type BrandingInput,
  type SettingsInput,
} from '../portal/service.js';

import { requirePermission } from './me.js';

export const portalRouter = Router();

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

/** Gate : renvoie l'id de l'utilisateur si authentifié + permission, sinon null. */
async function gate(req: Request, res: Response, module: string, action: string): Promise<string | null> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  if (!(await requirePermission(req.auth.sub, module, action))) {
    res.status(403).json({ error: 'forbidden', message: `Permission ${module}.${action} requise.` });
    return null;
  }
  return req.auth.sub;
}

// Vue opérateur (US-P-18) — tout utilisateur authentifié du tenant.
portalRouter.get('/api/v1/portal', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    res.json(await getPortal());
  } catch (err) {
    next(err);
  }
});

// Branding (US-P-13) — parametrage.configurer.
portalRouter.patch('/api/v1/portal/branding', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'parametrage', 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input: BrandingInput = {
      displayName: str(body.displayName),
      logoUrl: str(body.logoUrl),
      primaryColor: str(body.primaryColor),
      secondaryColor: str(body.secondaryColor),
    };
    res.json(await updateBranding(sub, input));
  } catch (err) {
    next(err);
  }
});

// Paramètres (US-P-14) — parametrage.configurer.
portalRouter.patch('/api/v1/portal/settings', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'parametrage', 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const input: SettingsInput = {
      currencies: Array.isArray(body.currencies) ? (body.currencies as string[]) : undefined,
      languages: Array.isArray(body.languages) ? (body.languages as string[]) : undefined,
      rules:
        typeof body.rules === 'object' && body.rules !== null
          ? (body.rules as Record<string, unknown>)
          : undefined,
    };
    res.json(await updateSettings(sub, input));
  } catch (err) {
    next(err);
  }
});

// Feature flags (US-P-17) — lecture : parametrage.lire.
portalRouter.get('/api/v1/portal/flags', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'parametrage', 'lire');
    if (!sub) return;
    res.json({ flags: await listFeatureFlags() });
  } catch (err) {
    next(err);
  }
});

// Activer/désactiver un flag — parametrage.configurer.
portalRouter.put('/api/v1/portal/flags/:key', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'parametrage', 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body.enabled !== 'boolean') {
      throw new HttpError('enabled (booléen) est requis.', 400, 'bad_request');
    }
    res.json(await setFeatureFlag(sub, req.params.key, body.enabled));
  } catch (err) {
    next(err);
  }
});

// Utilisateurs — liste (utilisateurs.lire).
portalRouter.get('/api/v1/portal/users', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'utilisateurs', 'lire');
    if (!sub) return;
    res.json({ users: await listUsers() });
  } catch (err) {
    next(err);
  }
});

// Création d'utilisateur (utilisateurs.configurer).
portalRouter.post('/api/v1/portal/users', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'utilisateurs', 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const phone = str(body.phone);
    const email = str(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const structureId = str(body.structureId);
    const roleCodes = Array.isArray(body.roleCodes) ? (body.roleCodes as string[]) : [];
    if (!structureId || !password) {
      throw new HttpError('structureId et password sont requis.', 400, 'bad_request');
    }
    const user = await createUser(sub, {
      email,
      phone: phone ?? '',
      password,
      structureId,
      roleCodes,
    });
    res.status(201).json({ user });
  } catch (err) {
    next(err);
  }
});

// Désactivation / réactivation (utilisateurs.configurer).
portalRouter.patch('/api/v1/portal/users/:id/status', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'utilisateurs', 'configurer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = body.status;
    if (status !== 'actif' && status !== 'desactive') {
      throw new HttpError('status : actif | desactive.', 400, 'bad_request');
    }
    res.json(await setUserStatus(sub, req.params.id, status));
  } catch (err) {
    next(err);
  }
});
