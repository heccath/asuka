// File des demandes de crédit (SC-BO-09 — Sprint 5-6) : pipeline de la demande
// (soumise → en_evaluation → en_comite → approuvée/refusée) branché sur
// /api/v1/credits/applications (credits.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchApplications, submitApplicationApi, type ApiApplication } from '../../../lib/credits';
import { fetchClients, type ApiKycRow } from '../../../lib/kyc';
import { fetchProducts, type ApiProduct } from '../../../lib/products';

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
  {
    id: 'D-2301',
    client: 'Awa Diallo',
    produit: 'Crédit commerce',
    montant: 1_500_000,
    duree: 12,
    statut: 'en_comite',
    date: '12/08/2026',
  },
  {
    id: 'D-2300',
    client: 'Moussa Sarr',
    produit: 'Crédit micro-entreprise',
    montant: 2_000_000,
    duree: 18,
    statut: 'en_evaluation',
    date: '12/08/2026',
  },
  {
    id: 'D-2299',
    client: 'Fatou Ndiaye',
    produit: 'Crédit équipement',
    montant: 800_000,
    duree: 9,
    statut: 'approuvee',
    date: '11/08/2026',
  },
  {
    id: 'D-2298',
    client: 'Ousmane Ba',
    produit: 'Crédit commerce',
    montant: 600_000,
    duree: 6,
    statut: 'refusee',
    date: '10/08/2026',
  },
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
  const { isDemo, permissions } = useSession();
  const canCreer = isDemo || permissions.some(p => p.module === 'credits' && p.action === 'creer');
  const [applications, setApplications] = useState<Application[]>(DEMO_APPLICATIONS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Application | null>(null);

  // Nouvelle demande (US-C-13) — client KYC validé + produit actif.
  const [createOpen, setCreateOpen] = useState(false);
  const [clientsList, setClientsList] = useState<{ id: string; nom: string }[]>([]);
  const [productsList, setProductsList] = useState<{ id: string; name: string }[]>([]);
  const [cClientId, setCClientId] = useState('');
  const [cProductId, setCProductId] = useState('');
  const [cAmount, setCAmount] = useState('');
  const [cDuration, setCDuration] = useState('');
  const [cBusy, setCBusy] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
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

  const openCreate = async (): Promise<void> => {
    setCClientId('');
    setCProductId('');
    setCAmount('');
    setCDuration('');
    setCError(null);
    setCreateOpen(true);
    if (isDemo) return;
    try {
      if (clientsList.length === 0) {
        const rows: ApiKycRow[] = await fetchClients();
        setClientsList(
          rows
            .filter(c => c.status === 'client' || c.kycStatus === 'valide')
            .map(c => ({
              id: c.id,
              nom: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.phone || c.id,
            }))
        );
      }
      if (productsList.length === 0) {
        const products: ApiProduct[] = await fetchProducts();
        setProductsList(
          products
            .filter(p => p.status === 'actif')
            .map(p => ({ id: p.id, name: `${p.name} (${p.code})` }))
        );
      }
    } catch {
      // les selects resteront vides — le serveur validera de toute façon
    }
  };

  const submitCreate = async (): Promise<void> => {
    if (!cClientId) {
      setCError('Choisissez le client.');
      return;
    }
    if (!cProductId) {
      setCError('Choisissez le produit.');
      return;
    }
    const amount = Number(cAmount.replace(/\s/g, ''));
    const duration = Number(cDuration);
    if (!Number.isFinite(amount) || amount <= 0) {
      setCError('Montant invalide.');
      return;
    }
    if (!Number.isFinite(duration) || duration <= 0) {
      setCError('Durée invalide (en mois).');
      return;
    }
    setCBusy(true);
    setCError(null);
    try {
      if (!isDemo) {
        await submitApplicationApi({
          clientId: cClientId,
          productId: cProductId,
          amount,
          duration,
        });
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
      } else {
        setApplications(prev => [
          {
            id: `DEM-${prev.length + 106}`,
            client: clientsList.find(c => c.id === cClientId)?.nom ?? 'Client démo',
            produit: productsList.find(p => p.id === cProductId)?.name ?? 'MCI',
            montant: amount,
            duree: duration,
            statut: 'soumise',
            date: new Date().toLocaleDateString('fr-FR'),
          },
          ...prev,
        ]);
      }
      setCreateOpen(false);
    } catch (err) {
      setCError(err instanceof ApiError ? err.message : 'Soumission impossible.');
    } finally {
      setCBusy(false);
    }
  };

  const byStatus = (s: string) => applications.filter(a => a.statut === s).length;
  const enAttente = byStatus('en_evaluation') + byStatus('en_comite');

  const columns: Column<Application>[] = [
    {
      key: 'id',
      header: 'N° demande',
      render: row => <span className="font-medium text-slate-200">{row.id}</span>,
    },
    { key: 'client', header: 'Client', render: row => row.client },
    { key: 'produit', header: 'Produit', render: row => row.produit },
    {
      key: 'montant',
      header: 'Montant',
      align: 'right',
      render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
    },
    { key: 'duree', header: 'Durée', render: row => `${row.duree} mois` },
    {
      key: 'statut',
      header: 'Statut',
      render: row => (
        <Badge tone={STATUS_TONE[row.statut] ?? 'neutral'}>
          {STATUS_LABEL[row.statut] ?? row.statut}
        </Badge>
      ),
    },
    { key: 'date', header: 'Déposée le', render: row => row.date },
  ];

  const pipelineIndex = selected ? PIPELINE_STEPS.indexOf(selected.statut) : -1;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Crédits"
        title="Demandes de crédit"
        description="File des demandes — de la soumission à la décision (US-C-13 → 22)."
        actions={
          canCreer ? (
            <Button size="sm" onClick={() => void openCreate()}>
              Nouvelle demande
            </Button>
          ) : null
        }
      />

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Demandes totales"
          value={String(applications.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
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
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-200"
          >
            Fermer
          </button>
        }
      >
        <div className="space-y-4">
          {selected ? (
            <>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-slate-900 px-3 py-2">
                  <p className="text-slate-400">Montant</p>
                  <p className="font-semibold text-slate-100">
                    {selected.montant.toLocaleString('fr-FR')} FCFA
                  </p>
                </div>
                <div className="rounded-xl bg-slate-900 px-3 py-2">
                  <p className="text-slate-400">Durée</p>
                  <p className="font-semibold text-slate-100">{selected.duree} mois</p>
                </div>
              </div>
              <div>
                <p className="mb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase">
                  Parcours
                </p>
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
                      <span className="text-[10px] text-slate-400">{STATUS_LABEL[step]}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <p className="text-xs text-slate-400">
                Statut actuel : {STATUS_LABEL[selected.statut] ?? selected.statut} — {enAttente}{' '}
                demande(s) en attente de traitement.
              </p>
            </>
          ) : null}
        </div>
      </Modal>

      {/* Nouvelle demande de crédit */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvelle demande"
        description="Client éligible (KYC validé + pièce d'identité) et produit actif requis."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={cBusy} disabled={cBusy} onClick={() => void submitCreate()}>
              Soumettre la demande
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {cError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {cError}
            </p>
          ) : null}
          <Select
            label="Client"
            value={cClientId}
            onChange={e => setCClientId(e.target.value)}
            placeholder={isDemo ? 'Démo : sélection simulée' : 'Choisir un client éligible'}
            options={
              isDemo
                ? [
                    { value: 'demo-client', label: 'Awa Diallo (KYC validé)' },
                    { value: 'demo-client-2', label: 'Oumar Sarr (KYC validé)' },
                  ]
                : clientsList.map(c => ({ value: c.id, label: c.nom }))
            }
          />
          <Select
            label="Produit"
            value={cProductId}
            onChange={e => setCProductId(e.target.value)}
            placeholder={isDemo ? 'Démo : sélection simulée' : 'Choisir un produit'}
            options={
              isDemo
                ? [
                    { value: 'demo-mci', label: 'Microcrédit individu MCI' },
                    { value: 'demo-epg', label: 'Épargne groupe EPG' },
                  ]
                : productsList.map(p => ({ value: p.id, label: p.name }))
            }
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Montant"
              type="number"
              min={0}
              prefix="FCFA"
              value={cAmount}
              onChange={e => setCAmount(e.target.value)}
              placeholder="500 000"
            />
            <Input
              label="Durée"
              type="number"
              min={1}
              suffix="mois"
              value={cDuration}
              onChange={e => setCDuration(e.target.value)}
              placeholder="12"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
