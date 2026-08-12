// Routes Comptabilité — Sprint 10–11 (US-O-14 → 18, 21 ; SC-BO-24 → 27, 29).
//  - GET  /api/v1/accounting/journal         : journal (pièces + lignes) ;
//  - GET  /api/v1/accounting/entries/:id     : pièce détaillée ;
//  - POST /api/v1/accounting/entries/manual  : saisie manuelle (brouillon) ;
//  - POST /api/v1/accounting/entries/:id/validate : validation (US-O-16) ;
//  - POST /api/v1/accounting/entries/:id/reverse  : contre-passation (US-O-15) ;
//  - GET  /api/v1/accounting/balance         : balance générale (US-O-17) ;
//  - GET  /api/v1/accounting/ledger?code=    : grand livre d'un compte ;
//  - GET  /api/v1/accounting/statements      : bilan + compte de résultat (US-O-21) ;
//  - GET  /api/v1/accounting/fec.csv         : export normalisé type FEC (US-O-21) ;
//  - POST /api/v1/accounting/bank-accounts   : compte bancaire (US-O-18) ;
//  - GET  /api/v1/accounting/bank-accounts   : liste ;
//  - POST /api/v1/accounting/bank-statements : import relevé CSV (US-O-18) ;
//  - GET  /api/v1/accounting/bank-statements : liste des relevés ;
//  - POST /api/v1/accounting/bank-statements/:id/reconcile : auto-lettrage ;
//  - GET  /api/v1/accounting/bank-statements/:id/recon     : écarts/lettrages ;
//  - POST /api/v1/accounting/reconciliations/:id/justify    : justification écart ;
//  - POST /api/v1/accounting/bank-statements/:id/validate   : validation relevé.
import { Router } from 'express';

import {
  adjustProvision,
  closePeriod,
  closeYear,
  computeDepreciation,
  computeProvisions,
  createFixedAsset,
  disposeFixedAsset,
  listFixedAssets,
  listPeriods,
  listProvisions,
  reopenPeriod,
  validateProvisions,
} from '../accounting/closing.js';
import {
  createBankAccount,
  createManualEntry,
  exportFec,
  financialStatements,
  generalBalance,
  generalLedger,
  getEntry,
  importBankStatement,
  justifyReconciliationItem,
  listBankAccounts,
  listBankStatements,
  listJournal,
  listReconciliation,
  reconcileStatement,
  reverseEntry,
  validateBankStatement,
  validateManualEntry,
} from '../accounting/service.js';
import { AuthError } from '../auth/errors.js';

import { requirePermission } from './me.js';

export const accountingRouter = Router();

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function mustAuth(req: { auth?: unknown }): string {
  const auth = req.auth as { sub?: string } | undefined;
  if (!auth?.sub) throw new AuthError('unauthorized', 'Jeton manquant.');
  return auth.sub;
}

// Journal — comptabilite.lire (US-O-14, SC-BO-24).
accountingRouter.get('/api/v1/accounting/journal', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    res.json({
      entries: await listJournal({
        journal: str(q.journal),
        from: str(q.from),
        to: str(q.to),
        structureId: str(q.structureId),
      }),
    });
  } catch (err) {
    next(err);
  }
});

// Pièce détaillée — comptabilite.lire (US-O-14).
accountingRouter.get('/api/v1/accounting/entries/:id', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    res.json({ entry: await getEntry(req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Saisie manuelle — comptabilite.creer (US-O-16) : brouillon équilibré.
accountingRouter.post('/api/v1/accounting/entries/manual', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'creer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as {
      journal?: unknown;
      entryDate?: unknown;
      lines?: unknown;
    };
    if (!Array.isArray(body.lines) || body.lines.length < 2) {
      res.status(400).json({ error: 'bad_request', message: 'lines (≥ 2) est requis.' });
      return;
    }
    const lines = body.lines.map(l => {
      const line = l as { accountCode?: unknown; debit?: unknown; credit?: unknown };
      if (typeof line.accountCode !== 'string' || line.accountCode.length === 0) {
        throw new Error('Chaque ligne exige accountCode.');
      }
      return {
        accountCode: line.accountCode,
        debit: num(line.debit),
        credit: num(line.credit),
      };
    });
    const entry = await createManualEntry({
      journal: str(body.journal),
      entryDate: body.entryDate ? new Date(body.entryDate as string) : new Date(),
      lines,
      createdBy: userId,
    });
    res.status(201).json({ entry });
  } catch (err) {
    next(err);
  }
});

// Validation d'une écriture manuelle — comptabilite.modifier (US-O-16).
accountingRouter.post('/api/v1/accounting/entries/:id/validate', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    res.json({ status: await validateManualEntry(req.params.id, userId) });
  } catch (err) {
    next(err);
  }
});

// Contre-passation — comptabilite.modifier (US-O-15, écriture irréversible).
accountingRouter.post('/api/v1/accounting/entries/:id/reverse', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    res.status(201).json({ reversal: await reverseEntry(req.params.id, userId) });
  } catch (err) {
    next(err);
  }
});

// Balance générale — comptabilite.lire (US-O-17, SC-BO-25).
accountingRouter.get('/api/v1/accounting/balance', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    res.json(
      await generalBalance({ from: str(q.from), to: str(q.to), structureId: str(q.structureId) })
    );
  } catch (err) {
    next(err);
  }
});

// Grand livre — comptabilite.lire (SC-BO-25).
accountingRouter.get('/api/v1/accounting/ledger', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    if (!str(q.code)) {
      res.status(400).json({ error: 'bad_request', message: 'code du compte requis.' });
      return;
    }
    res.json(
      await generalLedger(q.code as string, {
        from: str(q.from),
        to: str(q.to),
        structureId: str(q.structureId),
      })
    );
  } catch (err) {
    next(err);
  }
});

// États financiers — comptabilite.lire (US-O-21, SC-BO-29).
accountingRouter.get('/api/v1/accounting/statements', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    res.json(
      await financialStatements({ from: str(q.from), to: str(q.to), structureId: str(q.structureId) })
    );
  } catch (err) {
    next(err);
  }
});

// Export FEC — comptabilite.exporter (US-O-21, accounting.md §8.4).
accountingRouter.get('/api/v1/accounting/fec.csv', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'exporter'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.exporter requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    const csv = await exportFec({ from: str(q.from), to: str(q.to), structureId: str(q.structureId) });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="fec.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

// Compte bancaire — comptabilite.creer (US-O-18).
accountingRouter.post('/api/v1/accounting/bank-accounts', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'creer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!str(body.accountNo) || !str(body.bankName) || !str(body.label) || !str(body.chartAccountCode)) {
      res
        .status(400)
        .json({ error: 'bad_request', message: 'accountNo, bankName, label et chartAccountCode sont requis.' });
      return;
    }
    res.status(201).json({
      account: await createBankAccount({
        accountNo: body.accountNo as string,
        bankName: body.bankName as string,
        label: body.label as string,
        chartAccountCode: body.chartAccountCode as string,
      }),
    });
  } catch (err) {
    next(err);
  }
});

accountingRouter.get('/api/v1/accounting/bank-accounts', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    res.json({ accounts: await listBankAccounts() });
  } catch (err) {
    next(err);
  }
});

// Import relevé bancaire — comptabilite.creer (US-O-18, SC-BO-27).
accountingRouter.post('/api/v1/accounting/bank-statements', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'creer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (
      !str(body.bankAccountId) ||
      !str(body.periodStart) ||
      !str(body.periodEnd) ||
      num(body.openingBalance) === undefined ||
      num(body.closingBalance) === undefined ||
      typeof body.csv !== 'string'
    ) {
      res.status(400).json({
        error: 'bad_request',
        message: 'bankAccountId, periodStart, periodEnd, openingBalance, closingBalance et csv sont requis.',
      });
      return;
    }
    const result = await importBankStatement({
      bankAccountId: body.bankAccountId as string,
      periodStart: body.periodStart as string,
      periodEnd: body.periodEnd as string,
      openingBalance: num(body.openingBalance) ?? 0,
      closingBalance: num(body.closingBalance) ?? 0,
      fileName: str(body.fileName),
      importedBy: userId,
      csv: body.csv,
    });
    res.status(201).json({ statement: result });
  } catch (err) {
    next(err);
  }
});

accountingRouter.get('/api/v1/accounting/bank-statements', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    res.json({ statements: await listBankStatements(str(q.bankAccountId)) });
  } catch (err) {
    next(err);
  }
});

// Auto-lettrage — comptabilite.modifier (US-O-18).
accountingRouter.post('/api/v1/accounting/bank-statements/:id/reconcile', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    res.json(await reconcileStatement(req.params.id, userId));
  } catch (err) {
    next(err);
  }
});

// Détail rapprochement — comptabilite.lire (SC-BO-27).
accountingRouter.get('/api/v1/accounting/bank-statements/:id/recon', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    res.json({ items: await listReconciliation(req.params.id) });
  } catch (err) {
    next(err);
  }
});

// Justification d'un écart — comptabilite.modifier (commentaire obligatoire).
accountingRouter.post('/api/v1/accounting/reconciliations/:id/justify', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { justification?: unknown };
    if (typeof body.justification !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'justification est requis.' });
      return;
    }
    res.json({ status: await justifyReconciliationItem(req.params.id, body.justification, userId) });
  } catch (err) {
    next(err);
  }
});

// Validation du relevé — comptabilite.modifier (US-O-18, tous écarts justifiés).
accountingRouter.post('/api/v1/accounting/bank-statements/:id/validate', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    res.json({ status: await validateBankStatement(req.params.id, userId) });
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// Sprint 12–13 — Clôtures, immobilisations, provisions (US-O-19/20/22/23)
// =============================================================================

// Périodes — comptabilite.lire (US-O-19/20, SC-BO-28).
accountingRouter.get('/api/v1/accounting/periods', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    res.json({ periods: await listPeriods() });
  } catch (err) {
    next(err);
  }
});

// Clôture mensuelle — comptabilite.modifier (US-O-19).
accountingRouter.post('/api/v1/accounting/periods/close', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { year?: unknown; month?: unknown };
    const year = Number(body.year);
    const month = Number(body.month);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
      res.status(400).json({ error: 'bad_request', message: 'year et month (1-12) requis.' });
      return;
    }
    res.json({ period: await closePeriod(year, month, userId) });
  } catch (err) {
    next(err);
  }
});

// Réouverture contrôlée — comptabilite.modifier (US-O-19, motif obligatoire).
accountingRouter.post('/api/v1/accounting/periods/:id/reopen', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { reason?: unknown };
    if (typeof body.reason !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'reason (motif) est requis.' });
      return;
    }
    res.json({ period: await reopenPeriod(req.params.id, body.reason, userId) });
  } catch (err) {
    next(err);
  }
});

// Clôture annuelle + à-nouveaux — comptabilite.modifier (US-O-20).
accountingRouter.post('/api/v1/accounting/year/:year/close', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const year = Number(req.params.year);
    if (!Number.isInteger(year)) {
      res.status(400).json({ error: 'bad_request', message: 'year requis.' });
      return;
    }
    res.json({ status: await closeYear(year, userId) });
  } catch (err) {
    next(err);
  }
});

// Immobilisations — liste (US-O-22, SC-BO-30).
accountingRouter.get('/api/v1/accounting/assets', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    res.json({ assets: await listFixedAssets() });
  } catch (err) {
    next(err);
  }
});

// Création d'immobilisation — comptabilite.creer (US-O-22).
accountingRouter.post('/api/v1/accounting/assets', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'creer'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.creer requise.' });
      return;
    }
    const body = (req.body ?? {}) as {
      name?: unknown;
      acquisitionValue?: unknown;
      acquisitionDate?: unknown;
      depreciationMode?: unknown;
      usefulLifeMonths?: unknown;
      chartAccountCode?: unknown;
      depreciationAccountCode?: unknown;
    };
    if (typeof body.name !== 'string' || typeof body.acquisitionValue !== 'number' || typeof body.usefulLifeMonths !== 'number') {
      res.status(400).json({
        error: 'bad_request',
        message: 'name, acquisitionValue et usefulLifeMonths (mois) requis.',
      });
      return;
    }
    res.json({
      asset: await createFixedAsset({
        name: body.name,
        acquisitionValue: body.acquisitionValue,
        acquisitionDate: typeof body.acquisitionDate === 'string' ? body.acquisitionDate : undefined,
        depreciationMode: body.depreciationMode === 'degressif' ? 'degressif' : 'lineaire',
        usefulLifeMonths: body.usefulLifeMonths,
        chartAccountCode: typeof body.chartAccountCode === 'string' ? body.chartAccountCode : undefined,
        depreciationAccountCode:
          typeof body.depreciationAccountCode === 'string' ? body.depreciationAccountCode : undefined,
      }),
    });
  } catch (err) {
    next(err);
  }
});

// Amortissement du mois — comptabilite.modifier (US-O-22).
accountingRouter.post('/api/v1/accounting/assets/depreciate', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { period?: unknown };
    if (typeof body.period !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'period (AAAA-MM-01) requis.' });
      return;
    }
    res.json({ result: await computeDepreciation(body.period, userId) });
  } catch (err) {
    next(err);
  }
});

// Cession d'immobilisation — comptabilite.modifier (US-O-22).
accountingRouter.post('/api/v1/accounting/assets/:id/dispose', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as {
      disposalDate?: unknown;
      disposalValue?: unknown;
      soldTo?: unknown;
    };
    if (typeof body.disposalDate !== 'string' || typeof body.disposalValue !== 'number') {
      res.status(400).json({ error: 'bad_request', message: 'disposalDate et disposalValue requis.' });
      return;
    }
    res.json({
      asset: await disposeFixedAsset(
        req.params.id,
        {
          disposalDate: body.disposalDate,
          disposalValue: body.disposalValue,
          soldTo: typeof body.soldTo === 'string' ? body.soldTo : undefined,
        },
        userId
      ),
    });
  } catch (err) {
    next(err);
  }
});

// Provisions — liste (US-O-23, SC-BO-31).
accountingRouter.get('/api/v1/accounting/provisions', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'lire'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.lire requise.' });
      return;
    }
    const q = req.query as Record<string, string | undefined>;
    res.json({ provisions: await listProvisions(str(q.period)) });
  } catch (err) {
    next(err);
  }
});

// Calcul des provisions du mois — comptabilite.modifier (US-O-23).
accountingRouter.post('/api/v1/accounting/provisions/compute', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { period?: unknown };
    if (typeof body.period !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'period (AAAA-MM-01) requis.' });
      return;
    }
    res.json({ result: await computeProvisions(body.period, userId) });
  } catch (err) {
    next(err);
  }
});

// Validation des provisions — comptabilite.modifier (US-O-23, dotation/reprise).
// Validées pour TOUTE la période (period dans le corps) — pas d'id de ligne.
accountingRouter.post('/api/v1/accounting/provisions/validate', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { period?: unknown };
    if (typeof body.period !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'period (AAAA-MM-01) requis.' });
      return;
    }
    res.json({ result: await validateProvisions(body.period, userId) });
  } catch (err) {
    next(err);
  }
});

// Ajustement justifié d'une provision — comptabilite.modifier (US-O-23).
accountingRouter.post('/api/v1/accounting/provisions/:id/adjust', async (req, res, next) => {
  try {
    const userId = mustAuth(req);
    if (!(await requirePermission(userId, 'comptabilite', 'modifier'))) {
      res.status(403).json({ error: 'forbidden', message: 'Permission comptabilite.modifier requise.' });
      return;
    }
    const body = (req.body ?? {}) as { rate?: unknown; justification?: unknown };
    if (typeof body.rate !== 'number' || typeof body.justification !== 'string') {
      res.status(400).json({ error: 'bad_request', message: 'rate et justification requis.' });
      return;
    }
    res.json({ provision: await adjustProvision(req.params.id, body.rate, body.justification, userId) });
  } catch (err) {
    next(err);
  }
});
