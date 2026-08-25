// Service Facturation (SP19-T1 — US-P-19 → 21).
// HYBRIDE Drizzle/Prisma : Prisma pour le CRUD, Drizzle pour les SQL functions RLS.
import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb, getPrisma } from '../db/context.js';
import { HttpError } from '../http-errors.js';

const DEFAULT_PRICING = { subscription: 250000, sms: 25, transaction: 15 };

async function getPricing(): Promise<{ subscription: number; sms: number; transaction: number }> {
  const prisma = getPrisma();
  const row = await prisma.tenant.findFirst({ select: { config: true } });
  const billing = (row?.config as { billing?: Record<string, unknown> } | undefined)?.billing ?? {};
  const num = (v: unknown, f: number): number => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) && n >= 0 ? n : f; };
  return { subscription: num(billing.subscription, DEFAULT_PRICING.subscription), sms: num(billing.sms, DEFAULT_PRICING.sms), transaction: num(billing.transaction, DEFAULT_PRICING.transaction) };
}

export interface ConsumptionDetail { period: string; sms: { qty: number; amount: number }; transactions: { structureId: string | null; structureName: string | null; qty: number; amount: number }[]; }

export async function getConsumption(period: string): Promise<ConsumptionDetail> {
  const db = getDb();
  const { start, end } = periodRange(period);
  const pricing = await getPricing();
  const sms = await db.execute<{ qty: number }>(sql`SELECT count(*)::int AS qty FROM notification_deliveries nd JOIN notifications n ON n.id = nd.notification_id WHERE n.tenant_id = app_current_tenant() AND nd.channel = 'sms' AND nd.delivered_at >= ${start} AND nd.delivered_at < ${end}`);
  const tx = await db.execute<{ structureId: string | null; structureName: string | null; qty: number }>(sql`SELECT cr.structure_id AS "structureId", s.name AS "structureName", count(*)::int AS qty FROM cash_operations co JOIN cash_registers cr ON cr.id = co.register_id LEFT JOIN structures s ON s.id = cr.structure_id WHERE co.tenant_id = app_current_tenant() AND co.operation_date >= ${start} AND co.operation_date < ${end} AND co.status <> 'annulee' GROUP BY cr.structure_id, s.name ORDER BY s.name`);
  const smsQty = Number(sms.rows[0]?.qty ?? 0);
  return { period, sms: { qty: smsQty, amount: smsQty * pricing.sms }, transactions: tx.rows.map(r => ({ structureId: r.structureId, structureName: r.structureName, qty: Number(r.qty), amount: Number(r.qty) * pricing.transaction })) };
}

export interface InvoiceView { id: string; period: string; status: string; amount: number; amountPaid: number; balance: number; lines: { type: string; structureId: string | null; structureName: string | null; qty: number; unitPrice: number; amount: number }[]; payments: { id: string; amount: number; method: string; reference: string | null; paidAt: Date }[]; }

function periodRange(period: string): { start: Date; end: Date } {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) throw new HttpError(`Période invalide : ${period} (attendu YYYY-MM).`, 400, 'bad_request');
  return { start: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)), end: new Date(Date.UTC(Number(m[1]), Number(m[2]), 1)) };
}

function formatPeriod(date: Date): string { return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`; }

export async function generateInvoice(_actor: string, period: string): Promise<InvoiceView> {
  const prisma = getPrisma();
  const db = getDb();
  const { start } = periodRange(period);
  const pricing = await getPricing();
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu.', 400, 'bad_request');

  const existing = await prisma.billingInvoice.findFirst({ where: { period: start }, select: { id: true } });
  if (existing) return getInvoice(existing.id);

  const consumption = await getConsumption(period);
  const lines = [
    { type: 'abonnement', structureId: null, structureName: null, qty: 1, unitPrice: pricing.subscription, amount: pricing.subscription },
    ...(consumption.sms.qty > 0 ? [{ type: 'sms', structureId: null, structureName: null, qty: consumption.sms.qty, unitPrice: pricing.sms, amount: consumption.sms.amount }] : []),
    ...consumption.transactions.map(t => ({ type: 'transactions', structureId: t.structureId, structureName: t.structureName, qty: t.qty, unitPrice: pricing.transaction, amount: t.amount })),
  ];
  const total = lines.reduce((s, l) => s + l.amount, 0);
  const inserted = await prisma.billingInvoice.create({ data: { tenantId, period: start, status: 'emise', amount: String(total), amountPaid: '0' }, select: { id: true } });
  if (lines.length > 0) {
    await prisma.billingLineItem.createMany({ data: lines.map(l => ({ invoiceId: inserted.id, type: l.type, structureId: l.structureId, qty: l.qty, unitPrice: String(l.unitPrice), amount: String(l.amount) })) });
  }
  await auditWrite({ action: 'billing.invoice_generated', entityType: 'billing_invoices', entityId: inserted.id, after: { period, amount: total, lines: lines.length } });
  return getInvoice(inserted.id);
}

export async function listInvoices(): Promise<InvoiceView[]> {
  const prisma = getPrisma();
  const rows = await prisma.billingInvoice.findMany({ orderBy: { period: 'desc' } });
  const views: InvoiceView[] = [];
  for (const row of rows) { const view = await buildView(row.id); if (view) views.push(view); }
  return views;
}

export async function getInvoice(invoiceId: string): Promise<InvoiceView> {
  const view = await buildView(invoiceId);
  if (!view) throw new HttpError('Facture introuvable.', 404, 'not_found');
  return view;
}

async function buildView(invoiceId: string): Promise<InvoiceView | null> {
  const prisma = getPrisma();
  const invoice = await prisma.billingInvoice.findFirst({ where: { id: invoiceId } });
  if (!invoice) return null;
  const [lines, payments] = await Promise.all([
    prisma.billingLineItem.findMany({ where: { invoiceId }, include: { structure: { select: { name: true } } } }),
    prisma.billingPayment.findMany({ where: { invoiceId }, orderBy: { paidAt: 'asc' } }),
  ]);
  const amount = Number(invoice.amount); const amountPaid = Number(invoice.amountPaid);
  return { id: invoice.id, period: formatPeriod(invoice.period), status: invoice.status, amount, amountPaid, balance: amount - amountPaid,
    lines: lines.map(l => ({ type: l.type, structureId: l.structureId, structureName: l.structure?.name ?? null, qty: l.qty, unitPrice: Number(l.unitPrice), amount: Number(l.amount) })),
    payments: payments.map(p => ({ id: p.id, amount: Number(p.amount), method: p.method, reference: p.reference, paidAt: p.paidAt })) };
}

export interface PaymentInput { amount: number; method: string; reference?: string; }
const PAYMENT_METHODS = new Set(['mobile_money', 'virement', 'especes', 'carte']);

export async function payInvoice(actor: string, invoiceId: string, input: PaymentInput): Promise<InvoiceView> {
  const prisma = getPrisma();
  const db = getDb();
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw new HttpError('Montant invalide.', 400, 'bad_request');
  if (!PAYMENT_METHODS.has(input.method)) throw new HttpError(`Méthode invalide : ${input.method}`, 400, 'bad_request');
  const invoice = await prisma.billingInvoice.findFirst({ where: { id: invoiceId } });
  if (!invoice) throw new HttpError('Facture introuvable.', 404, 'not_found');
  const amount = Number(invoice.amount); const paidSoFar = Number(invoice.amountPaid);
  if (paidSoFar + input.amount - amount > 0.009) throw new HttpError(`Dépasse le solde.`, 409, 'conflict');
  const tenantId = (await db.execute<{ id: string }>(sql`SELECT app_current_tenant()::text AS id`)).rows[0]?.id;
  if (!tenantId) throw new HttpError('Tenant non résolu.', 400, 'bad_request');
  await prisma.billingPayment.create({ data: { invoiceId, tenantId, amount: String(input.amount), method: input.method, reference: input.reference ?? null, receivedBy: actor } });
  const newPaid = paidSoFar + input.amount; const status = newPaid >= amount - 0.009 ? 'payee' : 'partielle';
  await prisma.billingInvoice.update({ where: { id: invoiceId }, data: { amountPaid: String(newPaid), status, updatedAt: new Date() } });
  await auditWrite({ action: 'billing.payment_recorded', entityType: 'billing_payments', after: { invoiceId, amount: input.amount, method: input.method, status } });
  return getInvoice(invoiceId);
}
