// Liste des clients (SC-BO-06 — Sprint 3-4) : clients KYC validés branchés sur
// /api/v1/clients (clients.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ClientEditModal } from '../../../components/dossiers/ClientEditModal';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';
import { RowAction } from '../../../components/ui/DetailGrid';
import { ApiError } from '../../../lib/api';
import { fetchClients, convertClientApi, fetchProspects, type ApiKycRow } from '../../../lib/kyc';

interface ClientRow {
  id: string;
  nom: string;
  telephone: string;
  email: string | null;
  structure: string;
  kyc: string;
  status: string;
  date: string;
}

const DEMO_CLIENTS: ClientRow[] = [
  {
    id: 'CL-101',
    nom: 'DIALLO Awa',
    telephone: '+221 77 111 11 11',
    email: 'a.diallo@mail.sn',
    structure: 'Agence Dakar',
    kyc: 'valide',
    status: 'actif',
    date: '12/08/2026',
  },
  {
    id: 'CL-102',
    nom: 'SARR Aïssatou',
    telephone: '+221 77 222 22 22',
    email: null,
    structure: 'Agence Pikine',
    kyc: 'valide',
    status: 'actif',
    date: '11/08/2026',
  },
];

const KYC_META: Record<
  string,
  { label: string; tone: 'success' | 'neutral' | 'warning' | 'danger' }
> = {
  valide: { label: 'KYC validé', tone: 'success' },
  a_valider: { label: 'À valider', tone: 'warning' },
  pieces_demandees: { label: 'Pièces demandées', tone: 'neutral' },
  refuse: { label: 'Refusé', tone: 'danger' },
};

export default function ClientsPage() {
  const { isDemo, permissions } = useSession();
  const canCreer = isDemo || permissions.some(p => p.module === 'clients' && p.action === 'creer');
  const canModifier =
    !isDemo && permissions.some(p => p.module === 'clients' && p.action === 'modifier');
  const [clients, setClients] = useState<ClientRow[]>(DEMO_CLIENTS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ClientRow | null>(null);
  // Données brutes de l'API — préremplissage de la modale d'édition.
  const [rawRows, setRawRows] = useState<ApiKycRow[]>([]);
  const [editRaw, setEditRaw] = useState<ApiKycRow | null>(null);

  // Conversion prospect qualifié → client (US-C-08).
  const [convBusy, setConvBusy] = useState(false);
  const [convError, setConvError] = useState<string | null>(null);

  const canConvertir = (row: ClientRow): boolean =>
    canModifier && row.status === 'prospect_qualifie' && row.kyc === 'valide';

  const submitConvert = async (): Promise<void> => {
    if (!selected) return;
    setConvBusy(true);
    setConvError(null);
    try {
      if (!isDemo) {
        await convertClientApi(selected.id);
        await reload();
      } else {
        setClients(prev => prev.map(c => (c.id === selected.id ? { ...c, status: 'client' } : c)));
      }
      setSelected(null);
    } catch (err) {
      setConvError(err instanceof ApiError ? err.message : 'Conversion impossible.');
    } finally {
      setConvBusy(false);
    }
  };

  // Ouverture de dossier au guichet (US-C-04) — remplacé par la qualification
  // d'un prospect existant : un client est TOUJOURS un prospect converti.
  const [createOpen, setCreateOpen] = useState(false);
  const [eligible, setEligible] = useState<{ id: string; nom: string; phone: string }[]>([]);
  const [cClientId, setCClientId] = useState('');
  const [cBusy, setCBusy] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  const reload = async (): Promise<void> => {
    const list: ApiKycRow[] = await fetchClients();
    setClients(
      list.map(c => ({
        id: c.id,
        nom: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim(),
        telephone: c.phone ?? '—',
        email: c.email,
        structure: c.structureName ?? '—',
        kyc: c.kycStatus ?? '—',
        status: c.status,
        date: new Date(c.createdAt).toLocaleDateString('fr-FR'),
      }))
    );
    setRawRows(list);
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        await reload();
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les clients.');
      }
    })();
  }, [isDemo]);

  const openCreate = async (): Promise<void> => {
    setCClientId('');
    setCError(null);
    setCreateOpen(true);
    if (isDemo) return;
    try {
      const rows: ApiKycRow[] = await fetchProspects();
      setEligible(
        rows
          .filter(c => c.status === 'prospect_qualifie' && c.kycStatus === 'valide')
          .map(c => ({
            id: c.id,
            nom: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim() || c.phone || c.id,
            phone: c.phone ?? '',
          }))
      );
    } catch {
      setEligible([]);
    }
  };

  const submitCreate = async (): Promise<void> => {
    if (!cClientId) {
      setCError('Choisissez le prospect à qualifier en client.');
      return;
    }
    setCBusy(true);
    setCError(null);
    try {
      if (!isDemo) {
        await convertClientApi(cClientId);
        await reload();
      } else {
        const picked = eligible.find(e => e.id === cClientId);
        setClients(prev => [
          {
            id: `CL-${prev.length + 103}`,
            nom: picked?.nom ?? 'Client démo',
            telephone: picked?.phone || '+221 77 000 00 00',
            email: null,
            structure: 'Agence Dakar',
            kyc: 'valide',
            status: 'client',
            date: new Date().toLocaleDateString('fr-FR'),
          },
          ...prev,
        ]);
      }
      setCreateOpen(false);
    } catch (err) {
      setCError(err instanceof ApiError ? err.message : 'Qualification impossible.');
    } finally {
      setCBusy(false);
    }
  };

  const columns: Column<ClientRow>[] = [
    {
      key: 'nom',
      header: 'Client',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    { key: 'telephone', header: 'Téléphone', render: row => row.telephone },
    { key: 'structure', header: 'Agence', render: row => row.structure },
    {
      key: 'kyc',
      header: 'KYC',
      align: 'center',
      render: row => {
        const meta = KYC_META[row.kyc] ?? { label: row.kyc, tone: 'neutral' as const };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    { key: 'date', header: 'Enregistré le', render: row => row.date },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row =>
        canModifier ? (
          <RowAction
            label="Modifier"
            onClick={() => setEditRaw(rawRows.find(r => r.id === row.id) ?? null)}
          >
            <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path d="m5.43 12.26 7.24-7.24a1.5 1.5 0 0 1 2.12 0l1.19 1.19a1.5 1.5 0 0 1 0 2.12l-7.24 7.24a1.5 1.5 0 0 1-.9.44l-2.8.46a.5.5 0 0 1-.58-.58l.46-2.8c.04-.34.18-.65.4-.9l.11.07Z" />
            </svg>
          </RowAction>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Clients"
        title="Clients"
        description="Clients KYC validés de l'opérateur (US-C-05 → 07)."
        actions={
          canCreer ? (
            <Button size="sm" onClick={() => void openCreate()}>
              Qualifier un prospect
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
          label="Clients"
          value={String(clients.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard
          label="KYC validé"
          value={String(clients.filter(c => c.kyc === 'valide').length)}
          tone="success"
        />
        <StatCard
          label="À valider"
          value={String(clients.filter(c => c.kyc === 'a_valider').length)}
          tone="warning"
        />
        <StatCard
          label="Structures"
          value={String(new Set(clients.map(c => c.structure)).size)}
          tone="neutral"
        />
      </div>

      <Card title="Clients" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={clients}
          rowKey={r => r.id}
          emptyMessage="Aucun client — le premier client est créé après validation KYC d'un prospect."
          onRowClick={row => {
            setConvError(null);
            setSelected(row);
          }}
        />
      </Card>

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? selected.nom : ''}
        description={selected ? `Client ${selected.id.slice(0, 8)}` : ''}
        footer={
          selected && canConvertir(selected) ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Fermer
              </Button>
              <Button isLoading={convBusy} disabled={convBusy} onClick={() => void submitConvert()}>
                Convertir en client
              </Button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-200"
            >
              Fermer
            </button>
          )
        }
      >
        {selected ? (
          <div className="space-y-2 text-sm">
            {convError ? (
              <p
                role="alert"
                className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
              >
                {convError}
              </p>
            ) : null}
            <p>
              <span className="text-slate-400">Téléphone :</span> {selected.telephone}
            </p>
            {selected.email ? (
              <p>
                <span className="text-slate-400">Email :</span> {selected.email}
              </p>
            ) : null}
            <p>
              <span className="text-slate-400">Agence :</span> {selected.structure}
            </p>
            <p>
              <span className="text-slate-400">KYC :</span>{' '}
              <Badge tone={KYC_META[selected.kyc]?.tone ?? 'neutral'}>
                {KYC_META[selected.kyc]?.label ?? selected.kyc}
              </Badge>
            </p>
            <p>
              <span className="text-slate-400">Statut :</span>{' '}
              <Badge
                tone={
                  selected.status === 'actif' || selected.status === 'client' ? 'success' : 'danger'
                }
              >
                {selected.status}
              </Badge>
            </p>
            <p>
              <span className="text-slate-400">Enregistré :</span> {selected.date}
            </p>
            {canCreer && selected.status === 'prospect_qualifie' && selected.kyc !== 'valide' ? (
              <p className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-400">
                Conversion en client possible dès que le KYC est validé (US-C-08).
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Modification d'un dossier (identité + agence) */}
      <ClientEditModal
        dossier={editRaw}
        onClose={() => setEditRaw(null)}
        onSaved={() => reload()}
      />

      {/* Qualifier un prospect → client (US-C-08) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Qualifier un prospect en client"
        description="Seuls les prospects qualifiés avec KYC validé peuvent devenir clients."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button
              isLoading={cBusy}
              disabled={cBusy || (!isDemo && eligible.length === 0)}
              onClick={() => void submitCreate()}
            >
              Convertir en client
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
            label="Prospect qualifié (KYC validé)"
            value={cClientId}
            onChange={e => setCClientId(e.target.value)}
            placeholder={isDemo ? 'Démo : sélection simulée' : 'Choisir un prospect'}
            options={
              isDemo
                ? [
                    { value: 'demo-pq', label: 'Awa Diallo — KYC validé' },
                    { value: 'demo-pq-2', label: 'Oumar Sarr — KYC validé' },
                  ]
                : eligible.map(e => ({ value: e.id, label: `${e.nom} · ${e.phone}` }))
            }
          />
          {!isDemo && eligible.length === 0 ? (
            <p className="rounded-xl bg-slate-900 px-3 py-2 text-xs text-slate-400">
              Aucun prospect éligible : validez d&apos;abord le KYC d&apos;un prospect depuis la
              file <strong>Prospects</strong>.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
