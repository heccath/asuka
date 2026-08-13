// Épargne (US-C-35, SC-BO-épargne) : comptes d'épargne clients, soldes,
// dépôts/retraits du mois et statut. Données de démonstration en socle.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface CompteRow {
  id: string;
  client: string;
  produit: string;
  solde: number;
  depotsMois: number;
  retraitsMois: number;
  statut: 'actif' | 'bloque' | 'cloture';
}

const DEMO_COMPTES: CompteRow[] = [
  { id: 'EP-401', client: 'DIALLO Awa', produit: 'Épargne libre', solde: 240_000, depotsMois: 75_000, retraitsMois: 0, statut: 'actif' },
  { id: 'EP-402', client: 'SARR Oumar', produit: 'Épargne programmée', solde: 480_000, depotsMois: 100_000, retraitsMois: 0, statut: 'actif' },
  { id: 'EP-403', client: 'BA Fatou', produit: 'Épargne libre', solde: 95_000, depotsMois: 25_000, retraitsMois: 40_000, statut: 'actif' },
  { id: 'EP-404', client: 'KANE Moussa', produit: 'Dépôt à terme', solde: 1_200_000, depotsMois: 0, retraitsMois: 0, statut: 'bloque' },
  { id: 'EP-405', client: 'FALL Ndèye', produit: 'Épargne libre', solde: 0, depotsMois: 0, retraitsMois: 120_000, statut: 'cloture' },
];

const STATUS_META: Record<CompteRow['statut'], { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  actif: { label: 'Actif', tone: 'success' },
  bloque: { label: 'Bloqué', tone: 'warning' },
  cloture: { label: 'Clôturé', tone: 'neutral' },
};

const fmt = (n: number): string => n.toLocaleString('fr-FR') + ' FCFA';

const columns: Column<CompteRow>[] = [
  { key: 'client', header: 'Client', sortable: true, render: row => <span className="font-medium">{row.client}</span> },
  { key: 'produit', header: 'Produit', render: row => row.produit },
  { key: 'solde', header: 'Solde', align: 'right', sortable: true, render: row => <span className="tabular font-medium">{fmt(row.solde)}</span> },
  { key: 'depotsMois', header: 'Dépôts (mois)', align: 'right', render: row => <span className="tabular text-success">{fmt(row.depotsMois)}</span> },
  { key: 'retraitsMois', header: 'Retraits (mois)', align: 'right', render: row => <span className="tabular text-danger">{fmt(row.retraitsMois)}</span> },
  {
    key: 'statut',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
  },
];

export default function EpargnePage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Épargne</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Comptes d&apos;épargne clients — soldes, flux du mois et produits (US-C-35).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Épargne collectée" value="2,18 M FCFA" delta={{ value: '+1,8 %', direction: 'up', positive: true }} hint="ce mois" tone="brand" />
        <StatCard label="Comptes actifs" value="864" delta={{ value: '+12', direction: 'up', positive: true }} hint="vs mois dernier" tone="success" />
        <StatCard label="Dépôts (mois)" value="684 000 FCFA" hint="tous comptes" tone="neutral" />
        <StatCard label="Retraits (mois)" value="160 000 FCFA" hint="tous comptes" tone="warning" />
      </div>

      <Card title="Comptes d'épargne" subtitle="5 comptes de démonstration">
        <DataTable columns={columns} data={DEMO_COMPTES} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
