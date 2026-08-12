// Caisse (SC-BO-17 → 20 — Sprint 5–6) : journaux d'encaissement/décaissement,
// fonds de caisse et indicateurs (US-O-01 → 07). Données de démonstration.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface CashOp {
  id: string;
  receiptNo: string;
  type: string;
  category: string;
  client: string;
  montant: number;
  statut: string;
}

const DEMO_OPS: CashOp[] = [
  {
    id: 'OP-1',
    receiptNo: '000124',
    type: 'encaissement',
    category: 'Échéance',
    client: 'Fatou Ndiaye',
    montant: 120_000,
    statut: 'validee',
  },
  {
    id: 'OP-2',
    receiptNo: '000125',
    type: 'encaissement',
    category: 'Épargne',
    client: 'Aminata Sow',
    montant: 25_000,
    statut: 'validee',
  },
  {
    id: 'OP-3',
    receiptNo: '—',
    type: 'décaissement',
    category: 'Crédit',
    client: 'Ibrahima Fall',
    montant: 600_000,
    statut: 'en_attente_double_validation',
  },
];

const columns: Column<CashOp>[] = [
  { key: 'receiptNo', header: 'Reçu', render: row => row.receiptNo },
  {
    key: 'type',
    header: 'Type',
    render: row => (
      <Badge tone={row.type === 'encaissement' ? 'success' : 'warning'}>
        {row.type === 'encaissement' ? 'Encaissement' : 'Décaissement'}
      </Badge>
    ),
  },
  { key: 'category', header: 'Catégorie', render: row => row.category },
  { key: 'client', header: 'Client', render: row => row.client },

  {
    key: 'montant',
    header: 'Montant',
    render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
  },
  {
    key: 'statut',
    header: 'Statut',
    render: row =>
      row.statut === 'en_attente_double_validation' ? (
        <Badge tone="warning">Double validation requise</Badge>
      ) : (
        <Badge tone="success">Validée</Badge>
      ),
  },
];

export default function CaissePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Caisse</h1>
        <p className="mt-1 text-sm text-slate-500">
          Journal de caisse — opérations du jour, fonds et clôture (US-O-01 → 07).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Fonds de caisse" value="2 450 000 FCFA" />
        <StatCard label="Encaissé (jour)" value="845 000 FCFA" />
        <StatCard label="Décaissé (jour)" value="620 000 FCFA" />
        <StatCard label="Plafond caisse" value="3 000 000 FCFA" />
      </div>

      <Card title="Opérations du jour — Caisse principale">
        <DataTable columns={columns} data={DEMO_OPS} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
