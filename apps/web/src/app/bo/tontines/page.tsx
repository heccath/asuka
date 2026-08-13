// Tontines (SC-BO-épargne — Sprint) : cycles d'épargne rotative, membres,
// cotisations et prochaine levée. Données de démonstration en socle.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface TontineRow {
  id: string;
  nom: string;
  cycle: string;
  membres: number;
  cotisation: number;
  prochaineLevee: string;
  statut: 'en_cours' | 'complete' | 'paused';
}

const DEMO_TONTINES: TontineRow[] = [
  { id: 'TN-301', nom: 'Tontine Dakar Centre', cycle: 'Mensuel · 12 levées', membres: 12, cotisation: 50_000, prochaineLevee: '15/08/2026', statut: 'en_cours' },
  { id: 'TN-302', nom: 'Tontine des commerçantes', cycle: 'Hebdomadaire · 24 levées', membres: 24, cotisation: 25_000, prochaineLevee: '18/08/2026', statut: 'en_cours' },
  { id: 'TN-303', nom: 'Tontine Pikine Nord', cycle: 'Mensuel · 10 levées', membres: 10, cotisation: 100_000, prochaineLevee: '—', statut: 'paused' },
  { id: 'TN-304', nom: 'Tontine Thiès', cycle: 'Mensuel · 12 levées', membres: 12, cotisation: 40_000, prochaineLevee: '—', statut: 'complete' },
];

const STATUS_META: Record<TontineRow['statut'], { label: string; tone: 'success' | 'neutral' | 'warning' }> = {
  en_cours: { label: 'En cours', tone: 'success' },
  complete: { label: 'Terminée', tone: 'neutral' },
  paused: { label: 'Suspendue', tone: 'warning' },
};

const columns: Column<TontineRow>[] = [
  { key: 'nom', header: 'Tontine', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
  { key: 'cycle', header: 'Cycle', render: row => row.cycle },
  { key: 'membres', header: 'Membres', align: 'center', render: row => row.membres },
  {
    key: 'cotisation',
    header: 'Cotisation',
    align: 'right',
    render: row => <span className="tabular">{row.cotisation.toLocaleString('fr-FR')} FCFA</span>,
  },
  { key: 'prochaineLevee', header: 'Prochaine levée', align: 'right', render: row => row.prochaineLevee },
  {
    key: 'statut',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
  },
];

export default function TontinesPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Tontines</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Épargne rotative — cycles, cotisations et levées planifiées.
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Tontines actives" value="18" delta={{ value: '+2', direction: 'up', positive: true }} hint="ce mois" tone="brand" />
        <StatCard label="Membres engagés" value="312" hint="tous cycles confondus" tone="success" />
        <StatCard label="Cotisations collectées" value="48,6 M FCFA" hint="année en cours" tone="neutral" />
        <StatCard label="Prochaines levées" value="6" hint="dans les 7 jours" tone="neutral" />
      </div>

      <Card title="Cycles en cours" subtitle="4 tontines de démonstration">
        <DataTable columns={columns} data={DEMO_TONTINES} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
