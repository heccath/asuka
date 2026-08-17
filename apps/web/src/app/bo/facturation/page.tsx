// Facturation opérateur (US-P-19 → 21) : factures branchées sur
// /api/v1/billing/invoices (lecture opérateur). Consommation en démo (étiqueté).
'use client';

import { useEffect, useState } from 'react';

import { Badge, Card, DataTable, StatCard, Tabs, type Column } from '../../../components/ui';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchInvoices, type ApiInvoice } from '../../../lib/billing';

interface InvoiceRow {
  id: string;
  period: string;
  status: string;
  amount: number;
  amountPaid: number;
}

const DEMO_INVOICES: InvoiceRow[] = [
  { id: 'F-1', period: '2026-07', status: 'payee', amount: 302_350, amountPaid: 302_350 },
  { id: 'F-2', period: '2026-06', status: 'payee', amount: 311_875, amountPaid: 311_875 },
  { id: 'F-3', period: '2026-05', status: 'partielle', amount: 322_150, amountPaid: 200_000 },
];

const STATUS_META: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  payee: { label: 'Payée', tone: 'success' },
  partielle: { label: 'Partielle', tone: 'warning' },
  emise: { label: 'Émise', tone: 'neutral' },
  impayee: { label: 'Impayée', tone: 'danger' },
};

function fmt(n: number): string {
  return n.toLocaleString('fr-FR') + ' FCFA';
}

export default function FacturationPage() {
  const { isDemo } = useSession();
  const [invoices, setInvoices] = useState<InvoiceRow[]>(DEMO_INVOICES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      try {
        const list: ApiInvoice[] = await fetchInvoices();
        setInvoices(
          list.map(i => ({
            id: i.id,
            period: i.period,
            status: i.status,
            amount: Number(i.amount),
            amountPaid: Number(i.amount_paid),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Facturation indisponible.');
      }
    })();
  }, [isDemo]);

  const columns: Column<InvoiceRow>[] = [
    { key: 'period', header: 'Période', render: row => <span className="font-medium">{row.period}</span> },
    { key: 'amount', header: 'Montant', align: 'right', render: row => fmt(row.amount) },
    { key: 'amountPaid', header: 'Réglé', align: 'right', render: row => fmt(row.amountPaid) },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={(STATUS_META[row.status] ?? STATUS_META.emise).tone}>
          {(STATUS_META[row.status] ?? STATUS_META.emise).label}
        </Badge>
      ),
    },
  ];

  const total = invoices.reduce((s, i) => s + i.amount, 0);
  const paid = invoices.reduce((s, i) => s + i.amountPaid, 0);
  const impayees = invoices.filter(i => i.status === 'impayee' || i.status === 'emise').length;

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · Finances
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Facturation</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Abonnement et consommation de la plateforme (US-P-19 → 21).
        </p>
      </section>

      {error ? (
        <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Factures" value={String(invoices.length)} hint={liveLoaded ? 'API' : 'démo'} tone="brand" />
        <StatCard label="Total facturé" value={fmt(total)} tone="neutral" />
        <StatCard label="Total réglé" value={fmt(paid)} tone="success" />
        <StatCard label="Impayées" value={String(impayees)} tone="danger" />
      </div>

      <Tabs
        ariaLabel="Facturation"
        tabs={[
          {
            id: 'factures',
            label: 'Factures',
            content: (
              <Card title="Factures" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
                <DataTable columns={columns} data={invoices} rowKey={r => r.id} emptyMessage="Aucune facture." />
              </Card>
            ),
          },
          {
            id: 'consommation',
            label: 'Consommation',
            content: (
              <Card title="Consommation du mois — démo">
                <p className="text-sm text-slate-500">
                  SMS, transactions et abonnement (rapprochement des coûts) — démonstration.
                </p>
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}
