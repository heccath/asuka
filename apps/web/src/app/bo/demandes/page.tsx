// File des demandes de crédit (SC-BO-09) : liste filtrable, détail de demande
// (frise, évaluation, comité, décision, octroi, décaissement, garanties) et saisie
// d'une demande ou d'un brouillon — branchés sur /api/v1/credits/applications.
// Démo en repli pour « Explorer la démo » uniquement.
'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ApplicationDetail } from '../../../components/credits/ApplicationDetail';
import { CreditSimulator } from '../../../components/credits/CreditSimulator';
import { STATUS_LABEL, STATUS_TONE, fmt, fmtDate } from '../../../components/credits/format';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  SearchableSelect,
  StatStrip,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchApplications, submitApplicationApi, type ApiApplication } from '../../../lib/credits';
import { fetchGroups, type ApiGroup } from '../../../lib/groups';
import { fetchClients, type ApiKycRow } from '../../../lib/kyc';
import { fetchProducts, type ApiProduct } from '../../../lib/products';

const DEMO_APPLICATIONS: ApiApplication[] = [
  {
    id: 'D-2301',
    clientName: 'Awa Diallo',
    productName: 'Crédit commerce',
    amount: 1_500_000,
    duration: 12,
    status: 'en_comite',
    submittedAt: '2026-08-12',
    createdAt: '2026-08-12',
  },
  {
    id: 'D-2300',
    clientName: 'Moussa Sarr',
    productName: 'Crédit micro-entreprise',
    amount: 2_000_000,
    duration: 18,
    status: 'en_evaluation',
    submittedAt: '2026-08-12',
    createdAt: '2026-08-12',
  },
  {
    id: 'D-2299',
    clientName: 'Fatou Ndiaye',
    productName: 'Crédit équipement',
    amount: 800_000,
    duration: 9,
    status: 'approuvee',
    submittedAt: '2026-08-11',
    createdAt: '2026-08-11',
  },
  {
    id: 'D-2298',
    clientName: 'Ousmane Ba',
    productName: 'Crédit commerce',
    amount: 600_000,
    duration: 6,
    status: 'refusee',
    submittedAt: '2026-08-10',
    createdAt: '2026-08-10',
  },
];

export default function DemandesPage() {
  const { isDemo, permissions } = useSession();
  const router = useRouter();
  const canCreer = isDemo || permissions.some(p => p.module === 'credits' && p.action === 'creer');
  const [applications, setApplications] = useState<ApiApplication[]>(
    isDemo ? DEMO_APPLICATIONS : []
  );
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [clients, setClients] = useState<{ id: string; nom: string }[]>([]);
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [groups, setGroups] = useState<ApiGroup[]>([]);
  const [cClientId, setCClientId] = useState('');
  const [cProductId, setCProductId] = useState('');
  const [cGroupId, setCGroupId] = useState('');
  const [cAmount, setCAmount] = useState('');
  const [cDuration, setCDuration] = useState('');
  const [cBusy, setCBusy] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  const reload = useCallback(async (): Promise<void> => {
    if (isDemo) return;
    try {
      setApplications(await fetchApplications());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de charger les demandes.');
    } finally {
      setLoaded(true);
    }
  }, [isDemo]);

  useEffect(() => {
    void Promise.resolve().then(reload);
  }, [reload]);

  useEffect(() => {
    if (isDemo) return;
    fetchProducts()
      .then(list => setProducts(list.filter(p => p.status === 'actif')))
      .catch(() => undefined); // produits : droit parametrage.lire éventuellement absent
  }, [isDemo]);

  const productType = products.find(p => p.id === cProductId)?.type;
  const isGroupProduct = productType === 'credit_groupe';

  const openCreate = async (): Promise<void> => {
    setCClientId('');
    setCProductId('');
    setCGroupId('');
    setCAmount('');
    setCDuration('');
    setCError(null);
    setCreateOpen(true);
    if (isDemo) return;
    try {
      if (clients.length === 0) {
        const rows: ApiKycRow[] = await fetchClients();
        setClients(
          rows.map(c => ({
            id: c.id,
            nom: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.phone || c.id,
          }))
        );
      }
      if (products.length === 0) {
        setProducts((await fetchProducts()).filter(p => p.status === 'actif'));
      }
      if (groups.length === 0) setGroups((await fetchGroups()).filter(g => g.status === 'actif'));
    } catch {
      // listes facultatives : le serveur valide la saisie
    }
  };

  const submitCreate = async (draft: boolean): Promise<void> => {
    if (!cClientId) return setCError('Choisissez le client.');
    if (!cProductId) return setCError('Choisissez le produit.');
    if (isGroupProduct && !cGroupId)
      return setCError('Un crédit de groupe exige le groupe emprunteur.');
    const amount = Number(cAmount.replace(/\s/g, ''));
    const duration = Number(cDuration);
    if (!Number.isFinite(amount) || amount <= 0) return setCError('Montant invalide.');
    if (!Number.isInteger(duration) || duration <= 0) return setCError('Durée invalide (en mois).');
    setCBusy(true);
    setCError(null);
    try {
      const id = await submitApplicationApi({
        clientId: cClientId,
        productId: cProductId,
        amount,
        duration,
        groupId: isGroupProduct ? cGroupId : undefined,
        draft,
      });
      setCreateOpen(false);
      await reload();
      setSelectedId(id);
    } catch (err) {
      setCError(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
    } finally {
      setCBusy(false);
    }
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return applications.filter(
      a =>
        (!filter || a.status === filter) &&
        (!q ||
          `${a.clientName ?? ''} ${a.productName ?? ''} ${a.groupName ?? ''}`
            .toLowerCase()
            .includes(q))
    );
  }, [applications, filter, query]);

  const count = (s: string): number => applications.filter(a => a.status === s).length;

  const columns: Column<ApiApplication>[] = [
    {
      key: 'client',
      header: 'Client',
      render: r => <span className="text-ink font-medium">{r.clientName ?? '—'}</span>,
    },
    {
      key: 'produit',
      header: 'Produit',
      render: r => (r.groupName ? `${r.productName} · ${r.groupName}` : (r.productName ?? '—')),
    },
    { key: 'montant', header: 'Montant', align: 'right', render: r => fmt(Number(r.amount)) },
    { key: 'duree', header: 'Durée', render: r => `${r.duration} mois` },
    {
      key: 'statut',
      header: 'Statut',
      render: r => (
        <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>
          {STATUS_LABEL[r.status] ?? r.status}
        </Badge>
      ),
    },
    { key: 'date', header: 'Déposée le', render: r => fmtDate(r.submittedAt ?? r.createdAt) },
  ];

  if (selectedId && !isDemo) {
    return (
      <ApplicationDetail
        id={selectedId}
        onBack={() => setSelectedId(null)}
        onChanged={() => void reload()}
        onOpenContract={cid => router.push(`/bo/credits?contrat=${cid}`)}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Demandes de crédit"
        description="De la saisie au décaissement : évaluation, comité, décision, octroi."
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

      <StatStrip
        ariaLabel="Indicateurs des demandes"
        items={[
          {
            label: 'Demandes',
            value: String(applications.length),
            hint: isDemo ? 'démo' : undefined,
          },
          { label: 'En évaluation', value: String(count('en_evaluation')) },
          { label: 'En comité', value: String(count('en_comite')) },
          { label: 'Compléments attendus', value: String(count('complements')) },
        ]}
      />

      <Card title="File des demandes">
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Input
            label="Rechercher"
            placeholder="Client, produit, groupe"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <SearchableSelect
            label="Statut"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            options={[
              { value: '', label: 'Tous les statuts' },
              ...Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
        {loaded && !isDemo && applications.length === 0 ? (
          <div className="text-muted px-2.5 py-6 text-center text-sm">
            Aucune demande pour le moment.
            {canCreer ? (
              <div className="mt-3">
                <Button size="sm" onClick={() => void openCreate()}>
                  Saisir la première demande
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={visible}
            rowKey={r => r.id}
            emptyMessage="Aucune demande ne correspond au filtre."
            onRowClick={row => (isDemo ? undefined : setSelectedId(row.id))}
          />
        )}
      </Card>

      {!isDemo ? (
        <CreditSimulator
          isDemo={isDemo}
          products={(products.length ? products : []).map(p => ({ id: p.id, name: p.name }))}
        />
      ) : null}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvelle demande"
        description="Le contrôle d'éligibilité (KYC validé, pièce d'identité valide) a lieu à la soumission."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button variant="secondary" disabled={cBusy} onClick={() => void submitCreate(true)}>
              Enregistrer en brouillon
            </Button>
            <Button isLoading={cBusy} disabled={cBusy} onClick={() => void submitCreate(false)}>
              Soumettre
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
          <SearchableSelect
            label="Client"
            value={cClientId}
            onChange={e => setCClientId(e.target.value)}
            placeholder={isDemo ? 'Démo : sélection simulée' : 'Choisir un client'}
            options={
              isDemo
                ? [{ value: 'demo-client', label: 'Awa Diallo' }]
                : clients.map(c => ({ value: c.id, label: c.nom }))
            }
          />
          <SearchableSelect
            label="Produit"
            value={cProductId}
            onChange={e => setCProductId(e.target.value)}
            placeholder={isDemo ? 'Démo : sélection simulée' : 'Choisir un produit'}
            options={
              isDemo
                ? [{ value: 'demo-mci', label: 'Microcrédit individuel' }]
                : products.map(p => ({ value: p.id, label: `${p.name} (${p.code})` }))
            }
          />
          {isGroupProduct ? (
            <SearchableSelect
              label="Groupe emprunteur"
              value={cGroupId}
              onChange={e => setCGroupId(e.target.value)}
              placeholder="Choisir un groupe actif"
              hint="Le demandeur doit être membre actif du groupe."
              options={groups.map(g => ({ value: g.id, label: g.name }))}
            />
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Montant"
              type="number"
              min={0}
              prefix="FCFA"
              value={cAmount}
              onChange={e => setCAmount(e.target.value)}
            />
            <Input
              label="Durée"
              type="number"
              min={1}
              suffix="mois"
              value={cDuration}
              onChange={e => setCDuration(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
