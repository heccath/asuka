// Facturation de la plateforme (D10d) — LECTURE SEULE sur les tables existantes
// `billing_invoices`, `billing_line_items` et `billing_payments` (migrations 0001
// et 0016), plus la consommation SMS du mois courant lue dans
// `notification_deliveries`. Le client web appelait ces routes alors qu'aucun
// contrôleur ne les servait (suppression du multi-tenant, ADR-007).
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { HttpError } from '../http-errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type InvoiceRow = {
  id: string;
  period: string;
  status: string;
  amount: string;
  amount_paid: string;
  created_at: Date;
};

export async function listInvoices(): Promise<InvoiceRow[]> {
  const res = await getDb().execute<InvoiceRow>(sql`
    SELECT id, to_char(period, 'YYYY-MM') AS period, status::text AS status,
           amount::text AS amount, amount_paid::text AS amount_paid, created_at
      FROM billing_invoices
     ORDER BY period DESC, created_at DESC
     LIMIT 120`);
  return res.rows;
}

export interface InvoiceDetail {
  invoice: InvoiceRow;
  lines: { id: string; type: string; qty: number; unit_price: string; amount: string }[];
  payments: {
    id: string;
    amount: string;
    method: string;
    reference: string | null;
    paid_at: Date;
  }[];
}

export async function getInvoiceDetail(id: string): Promise<InvoiceDetail> {
  if (!UUID_RE.test(id)) throw new HttpError('Facture introuvable.', 404, 'not_found');
  const db = getDb();
  const inv = await db.execute<InvoiceRow>(sql`
    SELECT id, to_char(period, 'YYYY-MM') AS period, status::text AS status,
           amount::text AS amount, amount_paid::text AS amount_paid, created_at
      FROM billing_invoices WHERE id = ${id}::uuid`);
  if (inv.rows.length === 0) throw new HttpError('Facture introuvable.', 404, 'not_found');
  const lines = await db.execute<InvoiceDetail['lines'][number]>(sql`
    SELECT id, type, qty, unit_price::text AS unit_price, amount::text AS amount
      FROM billing_line_items WHERE invoice_id = ${id}::uuid ORDER BY type, id`);
  const payments = await db.execute<InvoiceDetail['payments'][number]>(sql`
    SELECT id, amount::text AS amount, method, reference, paid_at
      FROM billing_payments WHERE invoice_id = ${id}::uuid ORDER BY paid_at DESC`);
  return { invoice: inv.rows[0], lines: lines.rows, payments: payments.rows };
}

export type ConsumptionLine = {
  period: string;
  type: string;
  qty: number;
  amount: string;
};

export interface Consumption {
  /** Consommation facturée, par période et par nature (abonnement, sms, transactions). */
  consumption: ConsumptionLine[];
  /** Consommation SMS/e-mail du mois courant, avant facturation (notification_deliveries). */
  currentMonth: {
    period: string;
    byChannel: { channel: string; count: number; cost: string }[];
  };
}

export async function getConsumption(now: Date = new Date()): Promise<Consumption> {
  const db = getDb();
  const billed = await db.execute<ConsumptionLine>(sql`
    SELECT to_char(i.period, 'YYYY-MM') AS period, l.type,
           COALESCE(SUM(l.qty), 0)::int AS qty, COALESCE(SUM(l.amount), 0)::text AS amount
      FROM billing_line_items l
      JOIN billing_invoices i ON i.id = l.invoice_id
     GROUP BY i.period, l.type
     ORDER BY i.period DESC, l.type
     LIMIT 240`);
  const period = now.toISOString().slice(0, 7);
  const live = await db.execute<{ channel: string; count: number; cost: string }>(sql`
    SELECT channel, COUNT(*)::int AS count, COALESCE(SUM(cost), 0)::text AS cost
      FROM notification_deliveries
     WHERE to_char(delivered_at AT TIME ZONE 'UTC', 'YYYY-MM') = ${period}
     GROUP BY channel
     ORDER BY channel`);
  return { consumption: billed.rows, currentMonth: { period, byChannel: live.rows } };
}
