// Facturation plateforme (super admin) — branchée sur
// /api/v1/platform/billing/invoices (US-P-19 → 21) : factures réelles de tous
// les opérateurs + totaux. Mode démo (« Explorer la démo ») : repli local.
'use client';

import { useEffect, useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { DetailGrid } from '../../../components/ui/DetailGrid';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchPlatformBilling, type ApiPlatformInvoice } from '../../../lib/platform-operators';

interface DemoInvoice {
  id: string;
  tenant: string;
  periode: string;
  montant: number;
  statut: 'payee' | 'partielle' | 'due';
}

const DEMO_INVOICES: DemoInvoice[] = [
  { id: 'INV-2026-014', tenant: 'PILOT1 · IMF Soleil', periode: 'Août 2026', montant: 253_300, statut: 'payee' },
  { id: 'INV-2026-015', tenant: 'DEMO · IMF Dakar', periode: 'Août 2026', montant: 310_000, statut: 'partielle' },
  { id: 'INV-2026-016', tenant: 'RECIT2 · IMF Nord', periode: 'Août 2026', montant: 253_300, statut: 'due' },
  { id: 'INV-2026-017', tenant: 'SOLEIL · Microfinance SA', periode: 'Août 2026', montant: 0, statut: 'due' },
];

type StatusTone = 'success' | 'warning' | 'danger';

const STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  payee: { label: 'Payée', tone: 'success' },
  partielle: { label: 'Partielle', tone: 'warning' },
  due: { label: 'En attente', tone: 'danger' },
};

const fmt = (n: number): string => n.toLocaleString('fr-FR') + ' FCFA';
const fmtCompact = (n: number): string =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(n);

function statusOf(inv: { status: string; amount: number; amount_paid: number }): StatusTone {
  if (inv.status === 'payee' || (inv.amount_paid >= inv.amount && inv.amount > 0)) return 'success';
  if (inv.amount_paid > 0) return 'warning';
  return 'danger';
}

export default function PfFacturationPage() {
  const { isDemo } = useSession();
  const [invoices, setInvoices] = useState<ApiPlatformInvoice[]>([]);
  const [totals, setTotals] = useState({ ca_abonnements: 0, factures_emises: 0, factures_impayees: 0, total_impaye: 0 });
  const [selected, setSelected] = useState<ApiPlatformInvoice | null>(null);
  const [paymentSent, setPaymentSent] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    fetchPlatformBilling()
      .then(b => {
        if (!cancelled) {
          setInvoices(b.invoices);
          setTotals(b.totals);
          setLoaded(true);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Factures indisponibles.');
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const demoRows: DemoInvoice[] = isDemo ? DEMO_INVOICES : [];
  const liveRows = isDemo ? [] : invoices;

  const columns: Column<ApiPlatformInvoice | DemoInvoice>[] = [
    { key: 'id', header: 'Facture', render: row => <span className="font-medium">{row.id}</span> },
    {
      key: 'tenant',
      header: 'Opérateur',
      sortable: true,
      render: row =>
        'tenant_code' in row ? `${row.tenant_code} · ${row.tenant_name}` : (row as DemoInvoice).tenant,
    },
    {
      key: 'periode',
      header: 'Période',
      render: row => ('period' in row ? row.period : (row as DemoInvoice).periode),
    },
    {
      key: 'montant',
      header: 'Montant',
      align: 'right',
      render: row => {
        const m = 'amount' in row ? row.amount : (row as DemoInvoice).montant;
        return <span className="tabular font-medium">{fmt(m)}</span>;
      },
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => {
        const tone = 'amount' in row ? statusOf(row) : STATUS_META[(row as DemoInvoice).statut].tone;
        const label =
          'amount' in row ? STATUS_META[statusOf(row)].label : STATUS_META[(row as DemoInvoice).statut].label;
        return <Badge tone={tone}>{label}</Badge>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Console plateforme
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Facturation</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Abonnements, consommation SMS/transactions et règlements des opérateurs (US-P-19 → 21).{' '}
          {isDemo ? '— mode démonstration' : loaded ? '— Données API' : ''}
        </p>
      </section>

      {error ? (
        <p className="rounded-xl border border-danger-bg bg-danger-bg/40 px-4 py-3 text-sm text-danger">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="CA abonnements (mois)"
          value={isDemo ? '4,2 M FCFA' : fmtCompact(totals.ca_abonnements) + ' FCFA'}
          hint={isDemo ? 'vs mois dernier' : 'toutes périodes'}
          tone="brand"
        />
        <StatCard
          label="Factures émises"
          value={isDemo ? '16' : String(totals.factures_emises)}
          hint={isDemo ? 'août 2026' : 'toutes périodes'}
          tone="neutral"
        />
        <StatCard
          label="Factures impayées"
          value={isDemo ? '2' : String(totals.factures_impayees)}
          hint={isDemo ? 'à relancer' : 'à relancer'}
          tone="danger"
        />
        <StatCard
          label="Impayé total"
          value={isDemo ? '—' : fmtCompact(totals.total_impaye) + ' FCFA'}
          hint={isDemo ? 'tous opérateurs' : 'tous opérateurs'}
          tone="success"
        />
      </div>

      <Card
        title="Factures des opérateurs"
        subtitle={isDemo ? '4 factures de démonstration' : loaded ? 'Données API' : 'Chargement…'}
      >
        {!isDemo && invoices.length === 0 && loaded ? (
          <p className="px-2.5 py-3 text-sm text-slate-500">Aucune facture émise pour le moment.</p>
        ) : (
          <DataTable
            columns={columns}
            data={isDemo ? demoRows : liveRows}
            rowKey={r => r.id}
            onRowClick={row => {
              setPaymentSent(false);
              setSelected(row as ApiPlatformInvoice);
            }}
          />
        )}
      </Card>

      {/* Détail facture */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Facture ${selected.id}` : 'Facture'}
        description={
          selected
            ? isDemo
              ? `${(selected as unknown as DemoInvoice).tenant}`
              : `${selected.tenant_code} · ${selected.tenant_name}`
            : undefined
        }
        footer={
          selected ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Fermer
              </Button>
              {isDemo ? (
                <Button
                  disabled={selected.status === 'payee' || paymentSent}
                  onClick={() => {
                    setPaymentSent(true);
                    setTimeout(() => setSelected(null), 1400);
                  }}
                >
                  Enregistrer un règlement
                </Button>
              ) : null}
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            {paymentSent ? (
              <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
                Règlement enregistré — facture marquée payée, solde à jour.
              </p>
            ) : null}
            <DetailGrid
              items={
                isDemo
                  ? [
                      ['N° facture', selected.id],
                      ['Période', (selected as unknown as DemoInvoice).periode],
                      ['Abonnement', fmt(150_000)],
                      ['Total TTC', fmt((selected as unknown as DemoInvoice).montant)],
                      ['Statut', STATUS_META[(selected as unknown as DemoInvoice).statut].label],
                    ]
                  : [
                      ['N° facture', selected.id],
                      ['Période', selected.period],
                      ['Montant', fmt(selected.amount)],
                      ['Réglé', fmt(selected.amount_paid)],
                      ['Solde', fmt(selected.amount - selected.amount_paid)],
                      ['Statut', STATUS_META[statusOf(selected)].label],
                    ]
              }
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
