// Client facturation (back-office opérateur) — branchement de /bo/facturation
// sur /api/v1/billing/invoices (billing.controller.ts).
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

export interface ApiConsumption {
  period?: string;
  users?: number;
  contracts?: number;
  [key: string]: unknown;
}

export async function fetchConsumption(): Promise<ApiConsumption[]> {
  const res = await apiFetch<{ consumption: ApiConsumption[] }>('/api/v1/billing/consumption');
  return res.consumption;
}
