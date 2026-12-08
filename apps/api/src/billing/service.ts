// Facturation de la plateforme (D10d). Lecture sur les tables existantes
// `billing_invoices`, `billing_line_items` et `billing_payments` (migrations 0001
// et 0016), plus la consommation SMS du mois courant lue dans
// `notification_deliveries`. Le client web appelait ces routes alors qu'aucun
// contrôleur ne les servait (suppression du multi-tenant, ADR-007).
//
// Phase 10 (plan-erp-global.md) : le module n'était que LECTURE SEULE — aucun
// code de production n'écrivait dans ces tables (seuls les fixtures de test).
// `generateMonthlyInvoice()`/`recordInvoicePayment()` écrivent réellement :
// abonnement fixe (règle `facturation.abonnement_mensuel`) + consommation
// SMS/e-mail du mois agrégée depuis `notification_deliveries`, une facture par
// mois (contrainte `uq_billing_invoices_period`, migration 0114, garantit
// l'idempotence — même convention que `uq_repayments_client_uuid`). Gate :
// `facturation.creer` (migration 0113), porté par `comptable`/`dg` comme
// `facturation.lire`.
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { isUniqueViolation } from '../db/pg-errors.js';
import { HttpError } from '../http-errors.js';
import { getRuleValue } from '../rules/rules.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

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

/** 1er jour du mois PRÉCÉDENT celui de `now` (on facture un mois achevé). */
function defaultInvoicePeriod(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
}

const PERIOD_RE = /^\d{4}-\d{2}$/;

/** Parse "YYYY-MM" (saisie utilisateur) en 1er jour du mois ; 400 si invalide. */
export function parsePeriod(raw: string): Date {
  if (!PERIOD_RE.test(raw)) {
    throw new HttpError('Période invalide : format AAAA-MM attendu.', 400, 'bad_request');
  }
  const [year, month] = raw.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, 1));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1) {
    throw new HttpError('Période invalide : mois hors plage (01-12).', 400, 'bad_request');
  }
  return d;
}

/**
 * Génère (ou retrouve, si déjà générée) la facture du mois donné : abonnement
 * fixe + consommation SMS/e-mail réellement envoyée ce mois-là. Idempotent
 * par période — un second appel sur le même mois renvoie la facture déjà
 * créée sans la dupliquer ni la recalculer.
 */
export async function generateMonthlyInvoice(
  period: Date = defaultInvoicePeriod()
): Promise<InvoiceDetail> {
  const db = getDb();
  const periodKey = period.toISOString().slice(0, 7);

  const existing = await db.execute<{ id: string }>(sql`
    SELECT id FROM billing_invoices WHERE period = ${periodKey + '-01'}::date`);
  if (existing.rows.length > 0) return getInvoiceDetail(existing.rows[0].id);

  const subscription = await getRuleValue('facturation.abonnement_mensuel');
  const consumption = await db.execute<{ channel: string; count: number; cost: string }>(sql`
    SELECT channel, COUNT(*)::int AS count, COALESCE(SUM(cost), 0)::text AS cost
      FROM notification_deliveries
     WHERE to_char(delivered_at AT TIME ZONE 'UTC', 'YYYY-MM') = ${periodKey}
     GROUP BY channel
     ORDER BY channel`);

  const lines: { type: string; qty: number; unitPrice: number; amount: number }[] = [
    { type: 'abonnement', qty: 1, unitPrice: subscription.montant, amount: subscription.montant },
  ];
  for (const row of consumption.rows) {
    const amount = roundMoney(Number(row.cost));
    if (row.count === 0 && amount === 0) continue;
    lines.push({
      type: row.channel,
      qty: row.count,
      unitPrice: row.count > 0 ? roundMoney(amount / row.count) : 0,
      amount,
    });
  }
  const total = roundMoney(lines.reduce((sum, l) => sum + l.amount, 0));

  const inserted = await db.execute<{ id: string }>(sql`
    INSERT INTO billing_invoices (period, status, amount, amount_paid)
    VALUES (${periodKey + '-01'}::date, 'emise', ${total}, 0)
    ON CONFLICT (period) DO NOTHING
    RETURNING id`);
  if (inserted.rows.length === 0) {
    // Course concurrente : une autre requête vient de générer la même facture.
    const race = await db.execute<{ id: string }>(sql`
      SELECT id FROM billing_invoices WHERE period = ${periodKey + '-01'}::date`);
    return getInvoiceDetail(race.rows[0].id);
  }
  const invoiceId = inserted.rows[0].id;
  for (const line of lines) {
    await db.execute(sql`
      INSERT INTO billing_line_items (invoice_id, type, qty, unit_price, amount)
      VALUES (${invoiceId}::uuid, ${line.type}, ${line.qty}, ${line.unitPrice}, ${line.amount})`);
  }
  return getInvoiceDetail(invoiceId);
}

export interface RecordPaymentInput {
  amount: number;
  method: string;
  reference?: string | null;
  receivedBy: string;
}

/** Enregistre un règlement (partiel ou total) et met à jour le statut/solde de la facture. */
export async function recordInvoicePayment(
  invoiceId: string,
  input: RecordPaymentInput
): Promise<InvoiceDetail> {
  if (!UUID_RE.test(invoiceId)) throw new HttpError('Facture introuvable.', 404, 'not_found');
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new HttpError('Le montant du règlement doit être positif.', 400, 'bad_request');
  }
  const method = input.method.trim();
  if (!method) throw new HttpError('Le mode de règlement est requis.', 400, 'bad_request');

  const db = getDb();
  // BUG B26 / FAC-S2 (campagne de recette) : verrou de ligne pour fermer la
  // fenêtre de course entre deux soumissions concurrentes du même
  // règlement (sans lui, deux requêtes quasi simultanées pouvaient toutes
  // deux lire le même `amount_paid` périmé et passer le contrôle de solde).
  const inv = await db.execute<{ amount: string; amount_paid: string }>(sql`
    SELECT amount, amount_paid FROM billing_invoices WHERE id = ${invoiceId}::uuid FOR UPDATE`);
  if (inv.rows.length === 0) throw new HttpError('Facture introuvable.', 404, 'not_found');

  const total = Number(inv.rows[0].amount);
  const alreadyPaid = Number(inv.rows[0].amount_paid);
  const newPaid = roundMoney(alreadyPaid + input.amount);
  if (newPaid > total) {
    throw new HttpError(
      `Règlement refusé : ${input.amount} dépasse le solde restant ` +
        `(${roundMoney(total - alreadyPaid)}).`,
      400,
      'bad_request'
    );
  }

  // Idempotence (migration 0118) : rejouer la MÊME référence de
  // rapprochement pour cette facture (double-clic, retry réseau) est
  // refusé proprement plutôt que double-compté.
  try {
    await db.execute(sql`
      INSERT INTO billing_payments (invoice_id, amount, method, reference, received_by)
      VALUES (${invoiceId}::uuid, ${input.amount}, ${method}, ${input.reference ?? null},
              ${input.receivedBy}::uuid)`);
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new HttpError(
        'Règlement refusé : cette référence a déjà été utilisée pour cette facture (doublon).',
        409,
        'conflict'
      );
    }
    throw err;
  }

  const status = newPaid >= total ? 'payee' : newPaid > 0 ? 'partielle' : 'emise';
  await db.execute(sql`
    UPDATE billing_invoices
       SET amount_paid = ${newPaid}, status = ${status}::billing_status, updated_at = now()
     WHERE id = ${invoiceId}::uuid`);

  return getInvoiceDetail(invoiceId);
}
