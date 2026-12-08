// Liste des clients (SC-BO-06 — Sprint 3-4) : clients KYC validés branchés sur
// /api/v1/clients (clients.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ClientEditModal } from '../../../components/dossiers/ClientEditModal';
import {
  Badge,
  Button,
  DataTable,
  ActionGroup,
  FactRow,
  LinkButton,
  ListSummary,
  ListToolbar,
  RecordPanel,
  Modal,
  PageHeader,
  Select,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchClients, convertClientApi, fetchProspects, type ApiKycRow } from '../../../lib/kyc';

interface ClientRow {
  id: string;
  clientNo: string;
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
    clientNo: 'CL-00000101',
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
    clientNo: 'CL-00000102',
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
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'tous' | 'valide' | 'a_valider'>('tous');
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
        clientNo: c.clientNo,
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
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les clients.');
      } finally {
        // Phase 9 (fin-F1/G3) : posé aussi en cas d'échec — sinon l'écran
        // restait indéfiniment dans l'état "chargement" (confondu avec
        // "aucun client") quand l'appel échouait.
        setLiveLoaded(true);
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
            clientNo: `CL-${String(prev.length + 103).padStart(8, '0')}`,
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
      key: 'clientNo',
      header: 'N° client',
      sortable: true,
      render: row => <span className="font-mono text-sm">{row.clientNo}</span>,
    },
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

      <ListSummary
        items={[
          { value: clients.length, label: clients.length > 1 ? 'clients' : 'client' },
          {
            value: clients.filter(c => c.kyc === 'a_valider').length,
            label: 'à valider',
            alert: clients.some(c => c.kyc === 'a_valider'),
          },
          { value: new Set(clients.map(c => c.structure)).size, label: 'structures' },
        ]}
      />

      <section className="border-hairline bg-surface overflow-hidden rounded-xl border">
        <ListToolbar
          search={{
            value: query,
            onChange: setQuery,
            placeholder: 'Rechercher par nom, téléphone ou agence',
          }}
          filters={[
            { value: 'tous', label: 'Tous', count: clients.length },
            {
              value: 'valide',
              label: 'KYC validé',
              count: clients.filter(c => c.kyc === 'valide').length,
            },
            {
              value: 'a_valider',
              label: 'À valider',
              count: clients.filter(c => c.kyc === 'a_valider').length,
            },
          ]}
          active={filter}
          onFilter={v => setFilter(v as typeof filter)}
        />
        <DataTable
          search={false}
          columns={columns}
          data={clients.filter(
            c =>
              (filter === 'tous' || c.kyc === filter) &&
              (query.trim() === '' ||
                `${c.nom} ${c.telephone} ${c.structure}`
                  .toLowerCase()
                  .includes(query.trim().toLowerCase()))
          )}
          loading={!isDemo && !liveLoaded}
          rowKey={r => r.id}
          emptyMessage={
            query || filter !== 'tous'
              ? 'Aucun client ne correspond à ces critères.'
              : 'Aucun client pour le moment.'
          }
          emptyAction={
            query || filter !== 'tous' ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setQuery('');
                  setFilter('tous');
                }}
              >
                Effacer les filtres
              </Button>
            ) : null
          }
          onRowClick={row => {
            setConvError(null);
            setSelected(row);
          }}
        />
      </section>

      {selected ? (
        <RecordPanel
          open
          onClose={() => setSelected(null)}
          title={selected.nom}
          subtitle={`${selected.clientNo} · ${selected.structure}`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <div className="space-y-6">
                  <dl>
                    <FactRow label="Téléphone">{selected.telephone}</FactRow>
                    {selected.email ? <FactRow label="Email">{selected.email}</FactRow> : null}
                    <FactRow label="Agence">{selected.structure}</FactRow>
                    <FactRow label="Enregistré le">{selected.date}</FactRow>
                    <FactRow label="KYC">
                      <Badge tone={KYC_META[selected.kyc]?.tone ?? 'neutral'}>
                        {KYC_META[selected.kyc]?.label ?? selected.kyc}
                      </Badge>
                    </FactRow>
                    <FactRow label="Statut">
                      <Badge
                        tone={
                          selected.status === 'actif' || selected.status === 'client'
                            ? 'success'
                            : 'neutral'
                        }
                      >
                        {selected.status}
                      </Badge>
                    </FactRow>
                  </dl>
                  <div className="border-hairline flex flex-wrap items-center gap-3 border-t pt-5">
                    {isDemo ? (
                      <p className="text-muted text-sm">
                        Le dossier complet (crédits, épargne, tontines, documents) est disponible
                        connecté à l’API.
                      </p>
                    ) : (
                      <>
                        <LinkButton
                          href={`/bo/clients/${encodeURIComponent(selected.id)}`}
                          size="sm"
                        >
                          Ouvrir le dossier complet
                        </LinkButton>
                        <p className="text-muted text-xs">
                          Crédits, épargne, tontines et documents du client.
                        </p>
                      </>
                    )}
                  </div>
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <div className="space-y-8">
                  <ActionGroup
                    title="Parcours"
                    items={[
                      {
                        label: 'Convertir en client',
                        description: canConvertir(selected)
                          ? 'Le dossier passe au statut client et ouvre l’accès à l’espace client.'
                          : 'Disponible une fois le prospect qualifié et le KYC validé.',
                        disabled: !canConvertir(selected) || convBusy,
                        onClick: () => void submitConvert(),
                      },
                    ]}
                  />
                  <ActionGroup
                    title="Dossier"
                    items={[
                      {
                        label: 'Modifier les informations',
                        description: 'Nom, téléphone, email et agence de rattachement.',
                        disabled: !canModifier,
                        onClick: () => setEditRaw(rawRows.find(r => r.id === selected.id) ?? null),
                      },
                    ]}
                  />
                  {convError ? (
                    <p
                      role="alert"
                      className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {convError}
                    </p>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      ) : null}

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
            <p className="bg-elevated text-muted rounded-xl px-3 py-2 text-xs">
              Aucun prospect éligible : validez d&apos;abord le KYC d&apos;un prospect depuis la
              file <strong>Prospects</strong>.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
