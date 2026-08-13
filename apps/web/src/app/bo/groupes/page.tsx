// Groupes solidaires (US-C-08 → 10) : groupes de crédit avec caution solidaire,
// membres, montant garanti et statut. Données de démonstration en socle.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface GroupeRow {
  id: string;
  nom: string;
  president: string;
  membres: number;
  montant: number;
  echeance: string;
  statut: 'actif' | 'en_retard' | 'solde';
}

const DEMO_GROUPES: GroupeRow[] = [
  { id: 'GR-201', nom: 'Solidarité Médina', president: 'DIALLO Awa', membres: 8, montant: 2_400_000, echeance: '12/08/2026', statut: 'actif' },
  { id: 'GR-202', nom: 'Femmes de Pikine', president: 'SARR Aïssatou', membres: 10, montant: 3_000_000, echeance: '05/09/2026', statut: 'actif' },
  { id: 'GR-203', nom: 'Entrepreneurs Guédiawaye', president: 'FALL Ibrahima', membres: 6, montant: 1_800_000, echeance: '02/07/2026', statut: 'en_retard' },
  { id: 'GR-204', nom: 'Tisserands Thiès', president: 'KANE Moussa', membres: 7, montant: 2_100_000, echeance: '18/05/2026', statut: 'solde' },
];

const STATUS_META: Record<GroupeRow['statut'], { label: string; tone: 'success' | 'danger' | 'neutral' }> = {
  actif: { label: 'Actif', tone: 'success' },
  en_retard: { label: 'En retard', tone: 'danger' },
  solde: { label: 'Soldé', tone: 'neutral' },
};

const columns: Column<GroupeRow>[] = [
  { key: 'nom', header: 'Groupe', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
  { key: 'president', header: 'Président', render: row => row.president },
  { key: 'membres', header: 'Membres', align: 'center', render: row => row.membres },
  {
    key: 'montant',
    header: 'Montant garanti',
    align: 'right',
    sortable: true,
    render: row => <span className="tabular font-medium">{row.montant.toLocaleString('fr-FR')} FCFA</span>,
  },
  { key: 'echeance', header: 'Prochaine échéance', align: 'right', render: row => row.echeance },
  {
    key: 'statut',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
  },
];

export default function GroupesPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Groupes solidaires</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Crédits de groupe avec caution solidaire — membres, montant garanti et suivi des échéances (US-C-08 → 10).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Groupes actifs" value="42" delta={{ value: '+4', direction: 'up', positive: true }} hint="ce mois" tone="brand" />
        <StatCard label="Membres couverts" value="318" delta={{ value: '+2,6 %', direction: 'up', positive: true }} hint="vs trimestre dernier" tone="success" />
        <StatCard label="Encours groupe" value="96,8 M FCFA" hint="tous groupes confondus" tone="neutral" />
        <StatCard label="Groupes en retard" value="3" delta={{ value: 'à relancer', direction: 'down', positive: false }} tone="danger" />
      </div>

      <Card title="Groupes en cours" subtitle="4 groupes de démonstration">
        <DataTable columns={columns} data={DEMO_GROUPES} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
