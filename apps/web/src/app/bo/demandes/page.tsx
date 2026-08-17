// File des demandes de crédit (SC-BO-09 — Sprint 5-6) : pipeline de la demande
// (soumise → en_evaluation → en_comite → approuvée/refusée) branché sur
// /api/v1/credits/applications (credits.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { Badge, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchApplications, type ApiApplication } from '../../../lib/credits';

interface Application {
  id: string;
  client: string;
  produit: string;
  montant: number;
  duree: number;
  statut: string;
  date: string;
}

const DEMO_APPLICATIONS: Application[] = [
  { id: 'D-2301', client: 'Awa Diallo', produit: 'Crédit commerce', montant: 1_500_000, duree: 12, statut: 'en_comite', date: '12/08/2026' },
  { id: 'D-2300', client: 'Moussa Sarr', produit: 'Crédit micro-entreprise', montant: 2_000_000, duree: 18, statut: 'en_evaluation', date: '12/08/2026' },
  { id: 'D-2299', client: 'Fatou Ndiaye', produit: 'Crédit équipement', montant: 800_000, duree: 9, statut: 'approuvee', date: '11/08/2026' },
  { id: 'D-2298', client: 'Ousmane Ba', produit: 'Crédit commerce', montant: 600_000, duree: 6, statut: 'refusee', date: '10/08/2026' },
];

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

const PIPELINE_STEPS = ['soumise', 'en_evaluation', 'en_comite', 'approuvee'];

export default function DemandesPage() {
  const { isDemo } = useSession();
  const [applications, setApplications] = useState<Application[]>(DEMO_APPLICATIONS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Application | null>(null);

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      try {
        const list: ApiApplication[] = await fetchApplications();
        setApplications(
          list.map(a => ({
            id: a.id,
            client: a.clientName ?? '—',
            produit: a.productName ?? '—',
            montant: Number(a.amount),
            duree: a.duration,
            statut: a.status,
            date: new Date(a.submittedAt).toLocaleDateString('fr-FR'),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les demandes.');
      }
    })();
  }, [isDemo]);

  const byStatus = (s: string) => applications.filter(a => a.statut === s).length;
  const enAttente = byStatus('en_evaluation') + byStatus('en_comite');

  const columns: Column<Application>[] = [
    { key: 'id', header: 'N° demande', render: row => <span className="font-medium text-slate-800">{row.id}</span> },
    { key: 'client', header: 'Client', render: row => row.client },
    { key: 'produit', header: 'Produit', render: row => row.produit },
    { key: 'montant', header: 'Montant', align: 'right', render: row => row.montant.toLocaleString('fr-FR') + ' FCFA' },
    { key: 'duree', header: 'Durée', render: row => `${row.duree} mois` },
    {
      key: 'statut',
      header: 'Statut',
      render: row => <Badge tone={STATUS_TONE[row.statut] ?? 'neutral'}>{STATUS_LABEL[row.statut] ?? row.statut}</Badge>,
    },
    { key: 'date', header: 'Déposée le', render: row => row.date },
  ];

  const pipelineIndex = selected ? PIPELINE_STEPS.indexOf(selected.statut) : -1;

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · Crédits
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Demandes de crédit</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          File des demandes — de la soumission à la décision (US-C-13 → 22).
        </p>
      </section>

      {error ? (
        <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Demandes totales" value={String(applications.length)} hint={liveLoaded ? 'API' : 'démo'} tone="brand" />
        <StatCard label="En évaluation" value={String(byStatus('en_evaluation'))} tone="warning" />
        <StatCard label="En comité" value={String(byStatus('en_comite'))} tone="warning" />
        <StatCard label="Approuvées" value={String(byStatus('approuvee'))} tone="success" />
      </div>

      <Card title="File des demandes" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={applications}
          rowKey={r => r.id}
          emptyMessage="Aucune demande de crédit."
          onRowClick={row => setSelected(row)}
        />
      </Card>

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Demande ${selected.id}` : ''}
        description={selected ? `${selected.client} · ${selected.produit}` : ''}
        footer={
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
          >
            Fermer
          </button>
        }
      >
        <div className="space-y-4">
          {selected ? (
            <>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-slate-500">Montant</p>
                  <p className="font-semibold text-slate-900">{selected.montant.toLocaleString('fr-FR')} FCFA</p>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-slate-500">Durée</p>
                  <p className="font-semibold text-slate-900">{selected.duree} mois</p>
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Parcours</p>
                <ol className="flex items-center gap-1">
                  {PIPELINE_STEPS.map((step, i) => (
                    <li key={step} className="flex flex-1 flex-col items-center gap-1">
                      <span
                        className={`h-2 w-full rounded-full ${
                          i < pipelineIndex
                            ? 'bg-emerald-500'
                            : i === pipelineIndex
                              ? 'bg-primary-500'
                              : 'bg-slate-200'
                        }`}
                      />
                      <span className="text-[10px] text-slate-500">{STATUS_LABEL[step]}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <p className="text-xs text-slate-400">
                Statut actuel : {STATUS_LABEL[selected.statut] ?? selected.statut} — {enAttente} demande(s) en attente de traitement.
              </p>
            </>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
