// Facturation plateforme (Phase B — super admin) : abonnements, consommation
// (SMS, transactions) et règlements des opérateurs. Données de démonstration —
// branchement sur /api/v1/billing/* en Phase E.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { DetailGrid, ViewAction } from '../../../components/ui/DetailGrid';

interface InvoiceRow {
  id: string;
  tenant: string;
  periode: string;
  montant: number;
  statut: 'payee' | 'partielle' | 'due';
}

const DEMO_INVOICES: InvoiceRow[] = [
  { id: 'INV-2026-014', tenant: 'PILOT1 · IMF Soleil', periode: 'Août 2026', montant: 253_300, statut: 'payee' },
  { id: 'INV-2026-015', tenant: 'DEMO · IMF Dakar', periode: 'Août 2026', montant: 310_000, statut: 'partielle' },
  { id: 'INV-2026-016', tenant: 'RECIT2 · IMF Nord', periode: 'Août 2026', montant: 253_300, statut: 'due' },
  { id: 'INV-2026-017', tenant: 'SOLEIL · Microfinance SA', periode: 'Août 2026', montant: 0, statut: 'due' },
];

const STATUS_META: Record<InvoiceRow['statut'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  payee: { label: 'Payée', tone: 'success' },
  partielle: { label: 'Partielle', tone: 'warning' },
  due: { label: 'En attente', tone: 'danger' },
};

const fmt = (n: number): string => n.toLocaleString('fr-FR') + ' FCFA';

export default function PfFacturationPage() {
  const [invoices, setInvoices] = useState<InvoiceRow[]>(DEMO_INVOICES);
  const [selected, setSelected] = useState<InvoiceRow | null>(null);
  const [paymentSent, setPaymentSent] = useState(false);

  const recordPayment = () => {
    if (!selected) return;
    setInvoices(prev =>
      prev.map(i => (i.id === selected.id ? { ...i, statut: 'payee' as const } : i))
    );
    setPaymentSent(true);
    setTimeout(() => setSelected(null), 1400);
  };

  const columns: Column<InvoiceRow>[] = [
    { key: 'id', header: 'Facture', render: row => <span className="font-medium">{row.id}</span> },
    { key: 'tenant', header: 'Opérateur', sortable: true, render: row => row.tenant },
    { key: 'periode', header: 'Période', render: row => row.periode },
    {
      key: 'montant',
      header: 'Montant',
      align: 'right',
      render: row => <span className="tabular font-medium">{fmt(row.montant)}</span>,
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <ViewAction
          label={`Voir la facture ${row.id}`}
          onClick={() => {
            setPaymentSent(false);
            setSelected(row);
          }}
        />
      ),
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
          Abonnements, consommation SMS/transactions et règlements des opérateurs (US-P-19 → 21).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="CA abonnements (mois)" value="4,2 M FCFA" delta={{ value: '+8,1 %', direction: 'up', positive: true }} hint="vs mois dernier" tone="brand" />
        <StatCard label="Factures émises" value="16" hint="août 2026" tone="neutral" />
        <StatCard label="Factures impayées" value="2" hint="à relancer" tone="danger" />
        <StatCard label="Consommation SMS" value="128 400" hint="tous opérateurs" tone="success" />
      </div>

      <Card title="Factures des opérateurs" subtitle="4 factures de démonstration">
        <DataTable columns={columns} data={invoices} rowKey={r => r.id} />
      </Card>

      {/* Détail facture */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Facture ${selected.id}` : 'Facture'}
        description={selected ? `${selected.tenant} · ${selected.periode}` : undefined}
        footer={
          selected ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Fermer
              </Button>
              <Button disabled={selected.statut === 'payee' || paymentSent} onClick={recordPayment}>
                Enregistrer un règlement
              </Button>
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
              items={[
                ['N° facture', selected.id],
                ['Opérateur', selected.tenant],
                ['Période', selected.periode],
                ['Abonnement', fmt(150_000)],
                ['Consommation SMS', fmt(selected.montant - 150_000)],
                ['Total TTC', fmt(selected.montant)],
                ['Statut', STATUS_META[selected.statut].label],
                ['Échéance', '15 sept. 2026'],
              ]}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
