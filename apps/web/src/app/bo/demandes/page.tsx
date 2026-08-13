// File des demandes de crédit (SC-BO-09 — Sprint 5–6) : pipeline de la
// demande (brouillon → soumise → en_evaluation → en_comite → approuvée),
// avec montant, durée, client et produit. Données de démonstration en socle —
// le branchement sur GET /api/v1/credits/applications se fait avec l'auth réelle.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { DetailGrid, ViewAction } from '../../../components/ui/DetailGrid';

interface Application {
  id: string;
  client: string;
  produit: string;
  montant: number;
  duree: number;
  statut: string;
  date: string;
}

const STATUS_TONE: Record<string, 'neutral' | 'success' | 'warning' | 'danger'> = {
  brouillon: 'neutral',
  soumise: 'neutral',
  en_evaluation: 'warning',
  en_comite: 'warning',
  approuvee: 'success',
  refusee: 'danger',
  complements: 'warning',
  annulee: 'neutral',
};

const STATUS_LABEL: Record<string, string> = {
  brouillon: 'Brouillon',
  soumise: 'Soumise',
  en_evaluation: 'En évaluation',
  en_comite: 'En comité',
  approuvee: 'Approuvée',
  refusee: 'Refusée',
  complements: 'Compléments',
  annulee: 'Annulée',
};

const DEMO_APPLICATIONS: Application[] = [
  {
    id: 'D-2301',
    client: 'Awa Diallo',
    produit: 'Crédit commerce',
    montant: 1_500_000,
    duree: 12,
    statut: 'en_comite',
    date: '12 août 2026',
  },
  {
    id: 'D-2300',
    client: 'Moussa Sarr',
    produit: 'Crédit micro-entreprise',
    montant: 2_000_000,
    duree: 18,
    statut: 'en_evaluation',
    date: '12 août 2026',
  },
  {
    id: 'D-2299',
    client: 'Fatou Ndiaye',
    produit: 'Crédit équipement',
    montant: 800_000,
    duree: 9,
    statut: 'approuvee',
    date: '11 août 2026',
  },
  {
    id: 'D-2298',
    client: 'Ousmane Ba',
    produit: 'Crédit commerce',
    montant: 600_000,
    duree: 6,
    statut: 'refusee',
    date: '10 août 2026',
  },
];

export default function DemandesPage() {
  const [selected, setSelected] = useState<Application | null>(null);

  const columns: Column<Application>[] = [
    {
      key: 'id',
      header: 'N° demande',
      render: row => <span className="font-medium text-slate-800">{row.id}</span>,
    },
    { key: 'client', header: 'Client', render: row => row.client },
    { key: 'produit', header: 'Produit', render: row => row.produit },
    {
      key: 'montant',
      header: 'Montant',
      render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
    },
    { key: 'duree', header: 'Durée', render: row => `${row.duree} mois` },
    {
      key: 'statut',
      header: 'Statut',
      render: row => (
        <Badge tone={STATUS_TONE[row.statut] ?? 'neutral'}>{STATUS_LABEL[row.statut]}</Badge>
      ),
    },
    { key: 'date', header: 'Déposée le', render: row => row.date },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => <ViewAction label={`Voir la demande ${row.id}`} onClick={() => setSelected(row)} />,
    },
  ];

  const pipeline = DEMO_APPLICATIONS.reduce<Record<string, number>>((acc, a) => {
    acc[a.statut] = (acc[a.statut] ?? 0) + 1;
    return acc;
  }, {});
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Demandes de crédit</h1>
        <p className="mt-1 text-sm text-slate-500">
          Pipeline des demandes — évaluation, comité et décision (US-C-12 → 22).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="En attente" value={String(pipeline.en_evaluation ?? 0)} />
        <StatCard label="En comité" value={String(pipeline.en_comite ?? 0)} />
        <StatCard label="Approuvées" value={String(pipeline.approuvee ?? 0)} />
        <StatCard label="Total" value={String(DEMO_APPLICATIONS.length)} />
      </div>

      <Card title="File des demandes">
        <DataTable columns={columns} data={DEMO_APPLICATIONS} rowKey={r => r.id} />
      </Card>

      {/* Détail de la demande */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Demande ${selected.id}` : 'Demande'}
        description={selected ? `${selected.client} · déposée le ${selected.date}` : undefined}
        footer={
          selected ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Fermer
              </Button>
              <Button disabled={selected.statut !== 'en_comite'}>
                {selected.statut === 'en_comite' ? 'Passer au vote' : 'Suivre la demande'}
              </Button>
            </>
          ) : null
        }
      >
        {selected ? (
          <DetailGrid
            items={[
              ['N° demande', selected.id],
              ['Client', selected.client],
              ['Produit', selected.produit],
              ['Montant', selected.montant.toLocaleString('fr-FR') + ' FCFA'],
              ['Durée', `${selected.duree} mois`],
              ['Statut', STATUS_LABEL[selected.statut]],
              ['Déposée le', selected.date],
              ['Évaluation', selected.statut === 'en_evaluation' || selected.statut === 'en_comite' ? 'En cours' : '—'],
            ]}
          />
        ) : null}
      </Modal>
    </div>
  );
}
