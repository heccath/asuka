// Routes Imports de migration initiale (SP17 — US-P-10, integrations.md §6) :
//  - POST /api/v1/imports/clients : importer un fichier CSV de clients
//    (validation ligne à ligne, aucune ligne invalide importée) ;
//  - GET  /api/v1/imports          : historique des imports (traçabilité) ;
//  - GET  /api/v1/imports/:id      : détail + rapport d'erreurs.
// Gate : clients.creer (opérateur autorisé à créer des clients), lire → clients.lire.
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import { getImportDetail, importClients, listImports } from '../imports/service.js';

import { requirePermission } from './me.js';

export const importsRouter = Router();

// Import de clients (CSV) — clients.creer.
importsRouter.post('/api/v1/imports/clients', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'clients', 'creer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission clients.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const filename = typeof body.filename === 'string' ? body.filename : 'import-clients.csv';
    const content = typeof body.content === 'string' ? body.content : '';
    const structureId = typeof body.structureId === 'string' ? body.structureId : undefined;
    if (!content.trim()) {
      res.status(400).json({ error: 'bad_request', message: 'content (CSV) est requis.' });
      return;
    }
    if (!structureId) {
      res.status(400).json({ error: 'bad_request', message: 'structureId est requis.' });
      return;
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(structureId)) {
      res.status(400).json({ error: 'bad_request', message: 'structureId doit être un UUID.' });
      return;
    }
    const result = await importClients({ filename, content, structureId, actor: req.auth.sub });
    res.status(201).json({ import: result });
  } catch (err) {
    next(err);
  }
});

// Historique des imports — clients.lire.
importsRouter.get('/api/v1/imports', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'clients', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission clients.lire requise.' });
      return;
    }
    res.json({ imports: await listImports() });
  } catch (err) {
    next(err);
  }
});

// Détail + erreurs — clients.lire.
importsRouter.get('/api/v1/imports/:id', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    if (!(await requirePermission(req.auth.sub, 'clients', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission clients.lire requise.' });
      return;
    }
    res.json(await getImportDetail(req.params.id));
  } catch (err) {
    next(err);
  }
});
