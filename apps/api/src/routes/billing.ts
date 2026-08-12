// Routes Facturation (SP19-T1 — US-P-19 → 21) :
//  - GET  /api/v1/billing/invoices        : factures de l'opérateur ;
//  - GET  /api/v1/billing/invoices/:id    : détail (lignes + paiements) ;
//  - POST /api/v1/billing/invoices/generate : émettre la facture d'une période
//    (idempotent — 1 facture par tenant × mois) ;
//  - POST /api/v1/billing/invoices/:id/pay : régler (partiel ou total) ;
//  - GET  /api/v1/billing/consumption?period=YYYY-MM : consommation (US-P-20).
// Gates : lecture/export → facturation.lire ; génération/règlement →
// facturation.executer.
import { Router, type Request, type Response } from 'express';

import { AuthError } from '../auth/errors.js';
import {
  generateInvoice,
  getConsumption,
  getInvoice,
  listInvoices,
  payInvoice,
  type PaymentInput,
} from '../billing/service.js';
import { HttpError } from '../http-errors.js';

import { requirePermission } from './me.js';

export const billingRouter = Router();

async function gate(req: Request, res: Response, action: string): Promise<string | null> {
  if (!req.auth) throw new AuthError('unauthorized', 'Jeton manquant.');
  if (!(await requirePermission(req.auth.sub, 'facturation', action))) {
    res.status(403).json({ error: 'forbidden', message: `Permission facturation.${action} requise.` });
    return null;
  }
  return req.auth.sub;
}

billingRouter.get('/api/v1/billing/invoices', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'lire');
    if (!sub) return;
    res.json({ invoices: await listInvoices() });
  } catch (err) {
    next(err);
  }
});

billingRouter.get('/api/v1/billing/invoices/:id', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'lire');
    if (!sub) return;
    res.json({ invoice: await getInvoice(req.params.id) });
  } catch (err) {
    next(err);
  }
});

billingRouter.post('/api/v1/billing/invoices/generate', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'executer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const period = typeof body.period === 'string' ? body.period : currentPeriod();
    res.status(201).json({ invoice: await generateInvoice(sub, period) });
  } catch (err) {
    next(err);
  }
});

billingRouter.post('/api/v1/billing/invoices/:id/pay', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'executer');
    if (!sub) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
    const method = typeof body.method === 'string' ? body.method : '';
    const reference = typeof body.reference === 'string' ? body.reference : undefined;
    if (!method) throw new HttpError('method est requis.', 400, 'bad_request');
    const input: PaymentInput = { amount, method, reference };
    res.json({ invoice: await payInvoice(sub, req.params.id, input) });
  } catch (err) {
    next(err);
  }
});

billingRouter.get('/api/v1/billing/consumption', async (req, res, next) => {
  try {
    const sub = await gate(req, res, 'lire');
    if (!sub) return;
    const period = typeof req.query.period === 'string' ? req.query.period : currentPeriod();
    res.json({ consumption: await getConsumption(period) });
  } catch (err) {
    next(err);
  }
});

/** Période courante au format YYYY-MM (UTC). */
function currentPeriod(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}
