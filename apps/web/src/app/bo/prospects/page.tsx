// File KYC (SC-BO-05 — Sprint 3–4) : file des prospects à valider, avec
// statut, agence et actions. Données de démonstration en socle — le branchement
// sur GET /api/v1/kyc/prospects se fait avec l'auth réelle (SP2-T3).
'use client';

import { Badge, Button, Card, DataTable, type Column } from '../../../components/ui';

interface Prospect {
  id: string;
  nom: string;
  telephone: string;
  agence: string;
  statut: string;
  documents: number;
}

const DEMO_PROSPECTS: Prospect[] = [
  {
    id: 'P-1041',
    nom: 'Awa Diallo',
    telephone: '+221 77 111 11 11',
    agence: 'Agence Dakar Centre',
    statut: 'a_valider',
    documents: 2,
  },
  {
    id: 'P-1042',
    nom: 'Fatou Ndiaye',
    telephone: '+221 78 222 22 22',
    agence: 'Agence Pikine',
    statut: 'pieces_demandees',
    documents: 1,
  },
  {
    id: 'P-1043',
    nom: 'Ibrahima Fall',
    telephone: '+221 76 333 33 33',
    agence: 'Agence Guédiawaye',
    statut: 'a_valider',
    documents: 3,
  },
  {
    id: 'P-1044',
    nom: 'Ousmane Ba',
    telephone: '+221 70 444 44 44',
    agence: 'Agence Dakar Centre',
    statut: 'a_valider',
    documents: 2,
  },
];

const STATUT_BADGE: Record<
  string,
  { label: string; tone: 'warning' | 'info' | 'danger' | 'success' }
> = {
  a_valider: { label: 'À valider', tone: 'warning' },
  pieces_demandees: { label: 'Pièces demandées', tone: 'info' },
  valide: { label: 'Validé', tone: 'success' },
  refuse: { label: 'Refusé', tone: 'danger' },
};

const columns: Column<Prospect>[] = [
  {
    key: 'nom',
    header: 'Prospect',
    render: row => <span className="font-medium text-slate-800">{row.nom}</span>,
  },
  {
    key: 'telephone',
    header: 'Téléphone',
    render: row => <span className="tabular-nums">{row.telephone}</span>,
  },
  { key: 'agence', header: 'Agence', render: row => <span>{row.agence}</span> },
  {
    key: 'documents',
    header: 'Pièces',
    render: row => <span className="tabular-nums">{row.documents}</span>,
  },
  {
    key: 'statut',
    header: 'Statut',
    render: row => {
      const meta = STATUT_BADGE[row.statut] ?? { label: row.statut, tone: 'info' as const };
      return <Badge tone={meta.tone}>{meta.label}</Badge>;
    },
  },
  {
    key: 'id',
    header: 'Actions',
    render: row => (
      <a href={`/bo/clients/${row.id}`}>
        <Button size="sm" variant="secondary">
          Voir le dossier
        </Button>
      </a>
    ),
  },
];

export default function ProspectsPage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">File KYC</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Dossiers d&apos;inscription à valider (US-C-05 → 07) — données de démonstration.
        </p>
      </section>

      <Card title="Prospects en attente" subtitle="4 dossiers · filtrables par statut">
        <DataTable columns={columns} data={DEMO_PROSPECTS} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
