// Routes Reporting — Sprint 14–15 (US-O-33 → 36, US-P-12, reporting.md §3-8).
//  - GET  /api/v1/reporting/kpis            : KPIs portefeuille (US-O-33) ;
//  - GET  /api/v1/reporting/consolidated    : rapport consolidé siège (§9-5) ;
//  - GET  /api/v1/reporting/regulatory      : rapport réglementaire LCB-FT ;
//  - GET  /api/v1/reporting/social          : rapport social (§4) ;
//  - GET  /api/v1/reporting/definitions     : définitions programmées (§6) ;
//  - POST /api/v1/reporting/definitions     : créer une définition ;
//  - DELETE /api/v1/reporting/definitions/:id : supprimer ;
//  - POST /api/v1/reporting/definitions/:id/run : exécuter + archiver le run ;
//  - GET  /api/v1/reporting/runs            : historique des runs ;
//  - GET  /api/v1/reporting/export          : export CSV (reporting.exporter).
import { Router } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  consolidatedReport,
  createReportDefinition,
  dashboardKpis,
  deleteReportDefinition,
  listReportDefinitions,
  listReportRuns,
  regulatoryReport,
  reportToCsv,
  runReport,
  socialReport,
} from '../reporting/service.js';

import { requirePermission } from './me.js';

export const reportingRouter = Router();

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

async function checkPermission(sub: string, module: string, action: string): Promise<boolean> {
  return requirePermission(sub, module, action);
}

// KPIs portefeuille (US-O-33) — reporting.lire.
reportingRouter.get('/api/v1/reporting/kpis', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.lire requise.' });
      return;
    }
    res.json({ kpis: await dashboardKpis() });
  } catch (err) {
    next(err);
  }
});

// Rapport consolidé siège (reporting.md §9-5) — reporting.lire.
reportingRouter.get('/api/v1/reporting/consolidated', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.lire requise.' });
      return;
    }
    res.json({ report: await consolidatedReport() });
  } catch (err) {
    next(err);
  }
});

// Rapport réglementaire LCB-FT (US-O-35) — reporting.lire.
reportingRouter.get('/api/v1/reporting/regulatory', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.lire requise.' });
      return;
    }
    res.json({ report: await regulatoryReport() });
  } catch (err) {
    next(err);
  }
});

// Rapport social (reporting.md §4) — reporting.lire.
reportingRouter.get('/api/v1/reporting/social', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.lire requise.' });
      return;
    }
    res.json({ report: await socialReport() });
  } catch (err) {
    next(err);
  }
});

// --- Rapports programmés (reporting.md §6) -----------------------------------

// Liste des définitions — reporting.lire.
reportingRouter.get('/api/v1/reporting/definitions', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.lire requise.' });
      return;
    }
    res.json({ definitions: await listReportDefinitions() });
  } catch (err) {
    next(err);
  }
});

// Créer une définition — reporting.configurer.
reportingRouter.post('/api/v1/reporting/definitions', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'configurer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.configurer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = str(body.name);
    const type = body.type;
    if (!name || !['kpi', 'consolide', 'reglementaire', 'social'].includes(type as string)) {
      res.status(400).json({ error: 'bad_request', message: 'name et type (kpi|consolide|reglementaire|social) sont requis.' });
      return;
    }
    const result = await createReportDefinition({
      name,
      type: type as 'kpi' | 'consolide' | 'reglementaire' | 'social',
      config: typeof body.config === 'object' && body.config ? (body.config as Record<string, unknown>) : undefined,
      recipients: Array.isArray(body.recipients) ? (body.recipients as string[]) : undefined,
      periodicity: str(body.periodicity),
      format: str(body.format),
    });
    res.status(201).json({ definition: result });
  } catch (err) {
    next(err);
  }
});

// Supprimer une définition — reporting.configurer.
reportingRouter.delete('/api/v1/reporting/definitions/:id', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'configurer');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.configurer requise.' });
      return;
    }
    res.json(await deleteReportDefinition(req.params.id));
  } catch (err) {
    next(err);
  }
});

// Exécuter une définition + archiver le run — reporting.exporter.
reportingRouter.post('/api/v1/reporting/definitions/:id/run', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'exporter');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.exporter requise.' });
      return;
    }
    const result = await runReport(req.params.id, req.auth.sub);
    res.json({ run: result });
  } catch (err) {
    next(err);
  }
});

// Historique des runs — reporting.lire.
reportingRouter.get('/api/v1/reporting/runs', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'lire');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.lire requise.' });
      return;
    }
    const definitionId = str(req.query.definitionId);
    res.json({ runs: await listReportRuns(definitionId) });
  } catch (err) {
    next(err);
  }
});

// Export CSV d'une définition exécutée — reporting.exporter.
reportingRouter.get('/api/v1/reporting/export', async (req, res, next) => {
  try {
    if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
    const allowed = await checkPermission(req.auth.sub, 'reporting', 'exporter');
    if (!allowed) {
      res.status(403).json({ error: 'forbidden', message: 'Permission reporting.exporter requise.' });
      return;
    }
    const definitionId = str(req.query.definitionId);
    if (!definitionId) {
      res.status(400).json({ error: 'bad_request', message: 'definitionId est requis.' });
      return;
    }
    const { runId, type, data } = await runReport(definitionId, req.auth.sub);
    const csv = reportToCsv(data);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${type}-${runId.slice(0, 8)}.csv"`
    );
    res.send(csv);
  } catch (err) {
    next(err);
  }
});
