// Service Facturation (SP19-T1 — US-P-19 → 21) :
//  - tarifs par opérateur : tenants.config.billing (abonnement mensuel, SMS,
//    transaction) avec défauts socle ;
//  - generateInvoice(period) : facture mensuelle = abonnement + SMS (total) +
//    transactions (par structure via la caisse) — idempotent (1 facture par
//    tenant × période) ;
//  - listInvoices / getInvoice : détail lignes + paiements (US-P-19) ;
//  - payInvoice : règlement partiel ou total (US-P-21) — statut payee/partielle,
//    reçu tracé (billing_payments) ;
//  - getConsumption(period) : consommation par type et par structure (US-P-20).
// Requêtes scopées RLS tenant (getDb).
import { desc, eq, sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import {
  billingInvoices,
  billingLineItems,
  billingPayments,
  structures,
  tenants,
} from '../db/schema.js';
import { HttpError } from '../http-errors.js';

// ---------------------------------------------------------------------------
// Tarifs (tenants.config.billing — défauts socle, montants FCFA)
// ---------------------------------------------------------------------------
const DEFAULT_PRICING = { subscription: 250000, sms: 25, transaction: 15 };

async function getPricing(): Promise<{ subscription: number; sms: number; transaction: number }> {
  const db = getDb();
  const row = await db.select({ config: tenants.config }).from(tenants).limit(1).then(r => r[0]);
  const billing = (row?.config as { billing?: Record<string, unknown> } | undefined)?.billing ?? {};
  const num = (v: unknown, fallback: number): number => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  return {
    subscription: num(billing.subscription, DEFAULT_PRICING.subscription),
    sms: num(billing.sms, DEFAULT_PRICING.sms),
    transaction: num(billing.transaction, DEFAULT_PRICING.transaction),
  };
}

// ---------------------------------------------------------------------------
// Consommation (US-P-20)
// ---------------------------------------------------------------------------
export interface ConsumptionDetail {
  period: string;
  sms: { qty: number; amount: number };
  transactions: { structureId: string | null; structureName: string | null; qty: number; amount: number }[];
}

/** Consommation d'une période : SMS (global) + transactions (par structure). */
export async function getConsumption(period: string): Promise<ConsumptionDetail> {
  const db = getDb();
  const { start, end } = periodRange(period);
  const pricing = await getPricing();

  const sms = await db.execute<{ qty: number }>(sql`
    SELECT count(*)::int AS qty
    FROM notification_deliveries nd
    JOIN notifications n ON n.id = nd.notification_id
    WHERE n.tenant_id = app_current_tenant()
      AND nd.channel = 'sms'
      AND nd.delivered_at >= ${start} AND nd.delivered_at < ${end}
  `);

  const tx = await db.execute<{ structureId: string | null; structureName: string | null; qty: number }>(sql`
    SELECT cr.structure_id AS "structureId", s.name AS "structureName", count(*)::int AS qty
    FROM cash_operations co
    JOIN cash_registers cr ON cr.id = co.register_id
    LEFT JOIN structures s ON s.id = cr.structure_id
    WHERE co.tenant_id = app_current_tenant()
      AND co.operation_date >= ${start} AND co.operation_date < ${end}
      AND co.status <> 'annulee'
    GROUP BY cr.structure_id, s.name
    ORDER BY s.name
  `);

  const smsQty = Number(sms.rows[0]?.qty ?? 0);
  return {
    period,
    sms: { qty: smsQty, amount: smsQty * pricing.sms },
    transactions: tx.rows.map(r => ({
      structureId: r.structureId,
      structureName: r.structureName,
      qty: Number(r.qty),
      amount: Number(r.qty) * pricing.transaction,
    })),
  };
}

// ---------------------------------------------------------------------------
// Génération de facture (mensuelle, idempotente)
// ---------------------------------------------------------------------------
export interface InvoiceView {
  id: string;
  period: string;
  status: string;
  amount: number;
  amountPaid: number;
  balance: number;
  lines: { type: string; structureId: string | null; structureName: string | null; qty: number; unitPrice: number; amount: number }[];
  payments: { id: string; amount: number; method: string; reference: string | null; paidAt: Date }[];
}

function periodRange(period: string): { start: Date; end: Date } {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) throw new HttpError(`Période invalide : ${period} (attendu YYYY-MM).`, 400, 'bad_request');
  const start = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const end = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
  return { start, end };
}

export async function generateInvoice(_actor: string, period: string): Promise<InvoiceView> {
  const db = getDb();
  const { start } = periodRange(period);
  const pricing = await getPricing();
  const tenantId = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');

  // Idempotence : la facture du mois existe déjà → on la renvoie telle quelle.
  const existing = await db
    .select({ id: billingInvoices.id })
    .from(billingInvoices)
    .where(eq(billingInvoices.period, start))
    .limit(1)
    .then(r => r[0]);
  if (existing) {
    return getInvoice(existing.id);
  }

  const consumption = await getConsumption(period);

  const lines = [
    {
      type: 'abonnement',
      structureId: null,
      structureName: null,
      qty: 1,
      unitPrice: pricing.subscription,
      amount: pricing.subscription,
    },
    ...(consumption.sms.qty > 0
      ? [
          {
            type: 'sms',
            structureId: null,
            structureName: null,
            qty: consumption.sms.qty,
            unitPrice: pricing.sms,
            amount: consumption.sms.amount,
          },
        ]
      : []),
    ...consumption.transactions.map(t => ({
      type: 'transactions',
      structureId: t.structureId,
      structureName: t.structureName,
      qty: t.qty,
      unitPrice: pricing.transaction,
      amount: t.amount,
    })),
  ];
  const total = lines.reduce((s, l) => s + l.amount, 0);

  const inserted = await db
    .insert(billingInvoices)
    .values({ tenantId, period: start, status: 'emise', amount: String(total), amountPaid: '0' })
    .returning({ id: billingInvoices.id });

  const invoiceId = inserted[0].id;
  if (lines.length > 0) {
    await db.insert(billingLineItems).values(
      lines.map(l => ({
        invoiceId,
        type: l.type,
        structureId: l.structureId,
        qty: l.qty,
        unitPrice: String(l.unitPrice),
        amount: String(l.amount),
      }))
    );
  }

  await auditWrite({
    action: 'billing.invoice_generated',
    entityType: 'billing_invoices',
    entityId: invoiceId,
    after: { period, amount: total, lines: lines.length },
  });

  return getInvoice(invoiceId);
}

export async function listInvoices(): Promise<InvoiceView[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(billingInvoices)
    .orderBy(desc(billingInvoices.period));
  const views: InvoiceView[] = [];
  for (const row of rows) {
    const view = await buildView(row.id);
    if (view) views.push(view);
  }
  return views;
}

export async function getInvoice(invoiceId: string): Promise<InvoiceView> {
  const view = await buildView(invoiceId);
  if (!view) throw new HttpError('Facture introuvable.', 404, 'not_found');
  return view;
}

async function buildView(invoiceId: string): Promise<InvoiceView | null> {
  const db = getDb();
  const invoice = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.id, invoiceId))
    .limit(1)
    .then(r => r[0]);
  if (!invoice) return null;

  const [lines, payments] = await Promise.all([
    db
      .select({
        type: billingLineItems.type,
        structureId: billingLineItems.structureId,
        structureName: structures.name,
        qty: billingLineItems.qty,
        unitPrice: billingLineItems.unitPrice,
        amount: billingLineItems.amount,
      })
      .from(billingLineItems)
      .leftJoin(structures, eq(structures.id, billingLineItems.structureId))
      .where(eq(billingLineItems.invoiceId, invoiceId)),
    db
      .select({
        id: billingPayments.id,
        amount: billingPayments.amount,
        method: billingPayments.method,
        reference: billingPayments.reference,
        paidAt: billingPayments.paidAt,
      })
      .from(billingPayments)
      .where(eq(billingPayments.invoiceId, invoiceId))
      .orderBy(billingPayments.paidAt),
  ]);

  const amount = Number(invoice.amount);
  const amountPaid = Number(invoice.amountPaid);
  return {
    id: invoice.id,
    period: formatPeriod(invoice.period),
    status: invoice.status,
    amount,
    amountPaid,
    balance: amount - amountPaid,
    lines: lines.map(l => ({
      type: l.type,
      structureId: l.structureId,
      structureName: l.structureName,
      qty: l.qty,
      unitPrice: Number(l.unitPrice),
      amount: Number(l.amount),
    })),
    payments: payments.map(p => ({
      id: p.id,
      amount: Number(p.amount),
      method: p.method,
      reference: p.reference,
      paidAt: p.paidAt,
    })),
  };
}

function formatPeriod(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

// ---------------------------------------------------------------------------
// Règlement (US-P-21)
// ---------------------------------------------------------------------------
export interface PaymentInput {
  amount: number;
  method: string;
  reference?: string;
}

const PAYMENT_METHODS = new Set(['mobile_money', 'virement', 'especes', 'carte']);

export async function payInvoice(actor: string, invoiceId: string, input: PaymentInput): Promise<InvoiceView> {
  const db = getDb();
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new HttpError('Montant invalide.', 400, 'bad_request');
  }
  if (!PAYMENT_METHODS.has(input.method)) {
    throw new HttpError(`Méthode de paiement invalide : ${input.method}`, 400, 'bad_request');
  }

  const invoice = await db
    .select()
    .from(billingInvoices)
    .where(eq(billingInvoices.id, invoiceId))
    .limit(1)
    .then(r => r[0]);
  if (!invoice) throw new HttpError('Facture introuvable.', 404, 'not_found');

  const amount = Number(invoice.amount);
  const paidSoFar = Number(invoice.amountPaid);
  const overpay = paidSoFar + input.amount - amount;
  if (overpay > 0.009) {
    throw new HttpError(`Règlement refusé : dépasse le solde de ${overpay.toFixed(2)}.`, 409, 'conflict');
  }

  const tenantId = (
    await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)
  ).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu (requête hors contexte tenant).', 400, 'bad_request');
  await db.insert(billingPayments).values({
    invoiceId,
    tenantId,
    amount: String(input.amount),
    method: input.method,
    reference: input.reference ?? null,
    receivedBy: actor,
  });

  const newPaid = paidSoFar + input.amount;
  const status = newPaid >= amount - 0.009 ? 'payee' : 'partielle';
  await db
    .update(billingInvoices)
    .set({ amountPaid: String(newPaid), status, updatedAt: new Date() })
    .where(eq(billingInvoices.id, invoiceId));

  await auditWrite({
    action: 'billing.payment_recorded',
    entityType: 'billing_payments',
    after: { invoiceId, amount: input.amount, method: input.method, status },
  });

  return getInvoice(invoiceId);
}
