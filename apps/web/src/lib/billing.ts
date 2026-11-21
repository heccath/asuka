// Client facturation (back-office opérateur) — /api/v1/billing/* (billing.controller.ts,
// facturation.lire, lecture seule).
import { apiFetch } from './api';

export interface ApiInvoice {
  id: string;
  period: string;
  status: string;
  amount: string;
  amount_paid: string;
  created_at: string;
}

export async function fetchInvoices(): Promise<ApiInvoice[]> {
  const res = await apiFetch<{ invoices: ApiInvoice[] }>('/api/v1/billing/invoices');
  return res.invoices;
}

export interface ApiInvoiceDetail {
  invoice: ApiInvoice;
  lines: { id: string; type: string; qty: number; unit_price: string; amount: string }[];
  payments: {
    id: string;
    amount: string;
    method: string;
    reference: string | null;
    paid_at: string;
  }[];
}

export async function fetchInvoiceDetail(id: string): Promise<ApiInvoiceDetail> {
  return apiFetch(`/api/v1/billing/invoices/${encodeURIComponent(id)}`);
}

export interface ApiConsumptionLine {
  period: string;
  /** abonnement | sms | transactions */
  type: string;
  qty: number;
  amount: string;
}

export interface ApiConsumption {
  consumption: ApiConsumptionLine[];
  currentMonth: {
    period: string;
    byChannel: { channel: string; count: number; cost: string }[];
  };
}

export async function fetchConsumption(): Promise<ApiConsumption> {
  return apiFetch<ApiConsumption>('/api/v1/billing/consumption');
}
