// Liste des clients (SC-BO-06 — Sprint 3–4) : clients KYC validés avec encours
// et statut, accès au dossier complet. Données de démonstration en socle.
'use client';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface ClientRow {
  id: string;
  nom: string;
  telephone: string;
  agence: string;
  encours: number;
  statut: 'actif' | 'en_retard' | 'solde' | 'gele';
}

const DEMO_CLIENTS: ClientRow[] = [
  { id: 'CL-1001', nom: 'DIALLO Awa', telephone: '+221 77 111 11 11', agence: 'Agence Dakar Centre', encours: 312_500, statut: 'actif' },
  { id: 'CL-1002', nom: 'SARR Oumar', telephone: '+221 78 222 22 22', agence: 'Agence Pikine', encours: 450_000, statut: 'en_retard' },
  { id: 'CL-1003', nom: 'BA Fatou', telephone: '+221 76 333 33 33', agence: 'Agence Guédiawaye', encours: 187_500, statut: 'actif' },
  { id: 'CL-1004', nom: 'KANE Moussa', telephone: '+221 70 444 44 44', agence: 'Agence Dakar Centre', encours: 0, statut: 'solde' },
  { id: 'CL-1005', nom: 'FALL Ndèye', telephone: '+221 77 555 55 55', agence: 'Agence Thiès', encours: 900_000, statut: 'actif' },
  { id: 'CL-1006', nom: 'DIOP Ibrahima', telephone: '+221 76 666 66 66', agence: 'Agence Pikine', encours: 0, statut: 'gele' },
];

const STATUS_META: Record<ClientRow['statut'], { label: string; tone: 'success' | 'danger' | 'neutral' | 'warning' }> = {
  actif: { label: 'Actif', tone: 'success' },
  en_retard: { label: 'En retard', tone: 'danger' },
  solde: { label: 'Soldé', tone: 'neutral' },
  gele: { label: 'Gelé (AML)', tone: 'warning' },
};

const columns: Column<ClientRow>[] = [
  {
    key: 'nom',
    header: 'Client',
    sortable: true,
    render: row => (
      <a href={`/bo/clients/${row.id}`} className="font-medium text-primary-700 hover:underline">
        {row.nom}
      </a>
    ),
  },
  { key: 'telephone', header: 'Téléphone', render: row => row.telephone },
  { key: 'agence', header: 'Agence', sortable: true, render: row => row.agence },
  {
    key: 'encours',
    header: 'Encours',
    align: 'right',
    sortable: true,
    render: row => <span className="tabular font-medium">{row.encours.toLocaleString('fr-FR')} FCFA</span>,
  },
  {
    key: 'statut',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
  },
];

export default function ClientsPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Clients</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Portefeuille clients KYC validés — encours, agence et statut (SC-BO-06).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Clients actifs" value="1 248" delta={{ value: '+3,1 %', direction: 'up', positive: true }} hint="ce trimestre" tone="brand" />
        <StatCard label="Encours total" value="186,4 M FCFA" delta={{ value: '+5,2 %', direction: 'up', positive: true }} hint="vs mois dernier" tone="success" />
        <StatCard label="Clients en retard" value="23" delta={{ value: '−2', direction: 'down', positive: true }} hint="vs mois dernier" tone="danger" />
        <StatCard label="Comptes gelés (AML)" value="1" hint="contrôle en cours" tone="warning" />
      </div>

      <Card title="Portefeuille clients" subtitle="6 dossiers de démonstration — cliquer sur un nom ouvre le dossier">
        <DataTable columns={columns} data={DEMO_CLIENTS} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
