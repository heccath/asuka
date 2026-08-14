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

/** Ordre du pipeline — l'étape courante est mise en évidence dans la modale. */
const PIPELINE_STEPS = ['soumise', 'en_evaluation', 'en_comite', 'approuvee'];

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
  const [vote, setVote] = useState<'pour' | 'contre' | null>(null);
  const [voteSent, setVoteSent] = useState(false);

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
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Demandes de crédit
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Pipeline des demandes — évaluation, comité et décision (US-C-12 → 22).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="En attente" value={String(pipeline.en_evaluation ?? 0)} />
        <StatCard label="En comité" value={String(pipeline.en_comite ?? 0)} />
        <StatCard label="Approuvées" value={String(pipeline.approuvee ?? 0)} />
        <StatCard label="Total" value={String(DEMO_APPLICATIONS.length)} />
      </div>

      <Card title="File des demandes">
        <DataTable columns={columns} data={DEMO_APPLICATIONS} rowKey={r => r.id} />
      </Card>

      {/* Détail de la demande — pipeline + vote intégrés */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        size="lg"
        title={selected ? `Demande ${selected.id}` : 'Demande'}
        description={selected ? `${selected.client} · déposée le ${selected.date}` : undefined}
        footer={
          selected ? (
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-6">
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

            {/* Pipeline — étapes avec l'étape courante */}
            <div>
              <p className="mb-3 text-sm font-semibold text-slate-900">Parcours de la demande</p>
              <ol className="space-y-2">
                {PIPELINE_STEPS.map((step, i) => {
                  const idx = PIPELINE_STEPS.indexOf(selected.statut);
                  const done = i < idx;
                  const current = i === idx;
                  return (
                    <li key={step} className="flex items-center gap-3">
                      <span
                        className={`grid size-6 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                          done
                            ? 'bg-success text-white'
                            : current
                              ? 'bg-primary-600 text-white shadow-lg shadow-primary-600/25'
                              : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {done ? '✓' : i + 1}
                      </span>
                      <span
                        className={`text-[13px] ${
                          current ? 'font-semibold text-slate-900' : done ? 'text-slate-600' : 'text-slate-400'
                        }`}
                      >
                        {STATUS_LABEL[step]}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Vote du comité — action intégrée à la modale */}
            {selected.statut === 'en_comite' ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                {voteSent ? (
                  <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2.5 text-sm font-medium">
                    Vote enregistré — la demande reste au comité jusqu&apos;à 2 votes distincts (US-C-21).
                  </p>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-slate-900">Vote du comité</p>
                    <p className="text-sm text-slate-500">
                      Double validation requise : 2 personnes distinctes doivent voter.
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" variant="success" onClick={() => setVote('pour')}>
                        Pour
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setVote('contre')}>
                        Contre
                      </Button>
                    </div>
                    {vote ? (
                      <p className="text-sm text-slate-600">
                        Avis {vote === 'pour' ? 'favorable' : 'défavorable'} — confirmer le vote.
                      </p>
                    ) : null}
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={vote === null}
                        onClick={() => setVoteSent(true)}
                      >
                        Enregistrer le vote
                      </Button>
                      {vote ? (
                        <Button variant="ghost" size="sm" onClick={() => setVote(null)}>
                          Annuler
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
