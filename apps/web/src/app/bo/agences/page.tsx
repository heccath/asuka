// Agences (S4.3/S5.2 — plan-structures-agences.md) : vue consolidée des
// structures (DG), création, transfert de membre, fermeture avec motif,
// caisses rattachées (test direction — caisse.creer). Branché sur
// /api/v1/structures + /api/v1/portal/users + /api/v1/cash/registers.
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
  ActionGroup,
  FactRow,
  RecordPanel,
  StatStrip,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { createCashRegisterApi, fetchCashRegisters, type ApiCashRegister } from '../../../lib/cash';
import {
  attachMemberApi,
  createStructureApi,
  fetchStructures,
  fetchTenantUsers,
  setStructureStatusApi,
  type ApiStructure,
  type ApiTenantUser,
} from '../../../lib/structures';

interface AgenceRow {
  id: string;
  nom: string;
  type: string;
  zone: string;
  statut: 'active' | 'fermee';
  /** Indicateurs fictifs en démo ; l'API ne les expose pas encore. */
  clients?: number;
  encours?: number;
  equipe?: number;
  responsable?: string;
}

const DEMO_AGENCES: AgenceRow[] = [
  {
    id: 'st-1',
    nom: 'Siège Dakar',
    type: 'siege',
    zone: 'Dakar',
    statut: 'active',
    clients: 412,
    encours: 18_600_000,
    equipe: 9,
    responsable: 'Direction générale',
  },
  {
    id: 'st-2',
    nom: 'Agence Pikine',
    type: 'agence',
    zone: 'Pikine',
    statut: 'active',
    clients: 238,
    encours: 9_400_000,
    equipe: 5,
    responsable: 'Ousmane Sarr',
  },
  {
    id: 'st-3',
    nom: 'Agence Thiès',
    type: 'agence',
    zone: 'Thiès',
    statut: 'fermee',
    clients: 0,
    encours: 0,
    equipe: 0,
    responsable: '—',
  },
];

const fmtM = (v: number): string =>
  (v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

const DEMO_CAISSES: ApiCashRegister[] = [
  {
    id: 'cr-1',
    name: 'Caisse principale — Siège',
    type: 'principale',
    structureId: 'st-1',
    status: 'ouverte',
    fundFloor: '50000',
    cashCap: '1000000',
    opCap: '300000',
  },
  {
    id: 'cr-2',
    name: 'Caisse principale — Pikine',
    type: 'agence',
    structureId: 'st-2',
    status: 'fermee',
    fundFloor: '25000',
    cashCap: '500000',
    opCap: '200000',
  },
];

const TYPE_LABEL: Record<string, string> = {
  siege: 'Siège',
  agence: 'Agence',
  point_service: 'Point de service',
};

const STATUS_META: Record<AgenceRow['statut'], { label: string; tone: 'success' | 'neutral' }> = {
  active: { label: 'Active', tone: 'success' },
  fermee: { label: 'Fermée', tone: 'neutral' },
};

export default function AgencesPage() {
  const { isDemo, permissions } = useSession();
  const canConfigure = permissions.some(
    p => p.module === 'parametrage' && p.action === 'configurer'
  );
  const canCreateCaisse = permissions.some(p => p.module === 'caisse' && p.action === 'creer');
  const [agences, setAgences] = useState<AgenceRow[]>(DEMO_AGENCES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [users, setUsers] = useState<ApiTenantUser[]>([]);
  const [selected, setSelected] = useState<AgenceRow | null>(null);
  const [action, setAction] = useState<'transfert' | 'fermeture' | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionDone, setActionDone] = useState<string | null>(null);
  const [userId, setUserId] = useState('');
  const [motif, setMotif] = useState('');

  // Caisses de l'agence (test direction — caisse.creer).
  const [caisses, setCaisses] = useState<ApiCashRegister[]>([]);
  const [caisseForm, setCaisseForm] = useState(false);
  const [caisseName, setCaisseName] = useState('');
  const [caisseFloor, setCaisseFloor] = useState('');
  const [caisseCap, setCaisseCap] = useState('');
  const [caisseBusy, setCaisseBusy] = useState(false);
  const [caisseError, setCaisseError] = useState<string | null>(null);
  const [caisseDone, setCaisseDone] = useState<string | null>(null);

  // Création d'agence.
  const [createOpen, setCreateOpen] = useState(false);
  const [createNom, setCreateNom] = useState('');
  const [createType, setCreateType] = useState('agence');
  const [createZone, setCreateZone] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const reload = async (): Promise<void> => {
    const list: ApiStructure[] = await fetchStructures();
    setAgences(
      list.map(s => ({
        id: s.id,
        nom: s.name,
        type: s.type,
        zone: s.zone ?? '—',
        statut: s.active ? 'active' : 'fermee',
      }))
    );
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        await reload();
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les agences.');
      }
    })();
  }, [isDemo]);

  const openTransfert = async (row: AgenceRow) => {
    setSelected(row);
    setAction('transfert');
    setActionError(null);
    setActionDone(null);
    setUserId('');
    if (users.length === 0 && !isDemo) {
      try {
        setUsers(await fetchTenantUsers());
      } catch (err) {
        setActionError(
          err instanceof ApiError ? err.message : 'Impossible de charger les utilisateurs.'
        );
      }
    }
  };

  const runTransfert = async () => {
    if (!selected) return;
    if (isDemo) {
      setActionDone(`Membre transféré vers ${selected.nom} (démo).`);
      setAction(null);
      return;
    }
    if (!userId) {
      setActionError('Choisissez un utilisateur à transférer.');
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await attachMemberApi(selected.id, userId);
      setActionDone(`Membre rattaché à ${selected.nom}.`);
      setAction(null);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Transfert impossible.');
    } finally {
      setBusy(false);
    }
  };

  const runFermeture = async () => {
    if (!selected) return;
    if (isDemo) {
      setAgences(prev =>
        prev.map(a => (a.id === selected.id ? { ...a, statut: 'fermee' as const } : a))
      );
      setActionDone(`Agence ${selected.nom} fermée (démo).`);
      setAction(null);
      return;
    }
    if (!motif.trim()) {
      setActionError('Le motif de fermeture est obligatoire.');
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await setStructureStatusApi(selected.id, 'fermee', motif.trim());
      await reload();
      setActionDone(`Agence ${selected.nom} fermée.`);
      setAction(null);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Fermeture impossible.');
    } finally {
      setBusy(false);
    }
  };

  const runCreate = async () => {
    if (isDemo) {
      setAgences(prev => [
        {
          id: `st-${prev.length + 1}`,
          nom: createNom,
          type: createType,
          zone: createZone || '—',
          statut: 'active',
        },
        ...prev,
      ]);
      setCreateOpen(false);
      return;
    }
    if (!createNom.trim()) {
      setCreateError('Le nom de l’agence est requis.');
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      await createStructureApi({
        name: createNom.trim(),
        type: createType,
        zone: createZone.trim() || undefined,
      });
      setCreateOpen(false);
      setCreateNom('');
      setCreateZone('');
      await reload();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setCreateBusy(false);
    }
  };

  const openDetail = async (row: AgenceRow) => {
    setSelected(row);
    setAction(null);
    setActionError(null);
    setActionDone(null);
    setCaisseForm(false);
    setCaisseError(null);
    setCaisseDone(null);
    setCaisseName('');
    setCaisseFloor('');
    setCaisseCap('');
    if (isDemo) {
      setCaisses(DEMO_CAISSES.filter(c => c.structureId === row.id));
      return;
    }
    try {
      const all = await fetchCashRegisters();
      setCaisses(all.filter(c => c.structureId === row.id));
    } catch {
      setCaisses([]);
    }
  };

  const createCaisse = async () => {
    if (!selected) return;
    if (isDemo) {
      setCaisses(prev => [
        ...prev,
        {
          id: `cr-${prev.length + 1}`,
          name: caisseName,
          type: 'agence',
          structureId: selected.id,
          status: 'fermee',
          fundFloor: caisseFloor || '0',
          cashCap: caisseCap || '0',
          opCap: '0',
        },
      ]);
      setCaisseForm(false);
      setCaisseDone('Caisse créée (démo).');
      setCaisseName('');
      setCaisseFloor('');
      setCaisseCap('');
      return;
    }
    if (!caisseName.trim()) {
      setCaisseError('Le nom de la caisse est requis.');
      return;
    }
    setCaisseBusy(true);
    setCaisseError(null);
    try {
      await createCashRegisterApi({
        name: caisseName.trim(),
        structureId: selected.id,
        fundFloor: Number(caisseFloor) || 0,
        cashCap: Number(caisseCap) || 0,
      });
      const all = await fetchCashRegisters();
      setCaisses(all.filter(c => c.structureId === selected.id));
      setCaisseForm(false);
      setCaisseDone('Caisse créée — ouverture au guichet (caisse.ouvrir).');
      setCaisseName('');
      setCaisseFloor('');
      setCaisseCap('');
    } catch (err) {
      setCaisseError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setCaisseBusy(false);
    }
  };

  const actives = agences.filter(a => a.statut === 'active').length;

  const columns: Column<AgenceRow>[] = [
    {
      key: 'nom',
      header: 'Structure',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    { key: 'type', header: 'Type', render: row => TYPE_LABEL[row.type] ?? row.type },
    { key: 'zone', header: 'Zone', render: row => row.zone },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Administration"
        title="Agences"
        description="Vue consolidée des structures — création, rattachement des membres et fermeture avec motif (RG-S4 / RG-S5)."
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
          label="Structures"
          value={String(agences.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Actives" value={String(actives)} tone="success" />
        <StatCard label="Fermées" value={String(agences.length - actives)} tone="neutral" />
        <StatCard
          label="Équipe"
          value={users.length > 0 ? String(users.length) : '—'}
          tone="warning"
        />
      </div>

      <Card
        title="Structures"
        subtitle={liveLoaded ? 'Données API' : '3 structures de démonstration'}
        actions={
          (isDemo || canConfigure) && (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Nouvelle agence
            </Button>
          )
        }
      >
        <DataTable
          columns={columns}
          data={agences}
          rowKey={r => r.id}
          emptyMessage="Aucune structure."
          onRowClick={row => {
            void openDetail(row);
          }}
        />
      </Card>

      {/* Fiche d'une agence : informations, caisses et gestion séparées */}
      {selected ? (
        <RecordPanel
          open
          onClose={() => setSelected(null)}
          title={selected.nom}
          subtitle={`${TYPE_LABEL[selected.type] ?? selected.type} · ${selected.zone} · ${STATUS_META[selected.statut].label}`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <div className="space-y-6">
                  <StatStrip
                    ariaLabel="Indicateurs de l'agence"
                    items={[
                      {
                        label: 'Clients',
                        value: selected.clients === undefined ? '—' : String(selected.clients),
                        hint: 'rattachés à la structure',
                      },
                      {
                        label: 'Encours',
                        value: selected.encours === undefined ? '—' : fmtM(selected.encours),
                        unit: selected.encours === undefined ? undefined : 'M FCFA',
                        hint: 'crédits décaissés',
                      },
                      {
                        label: 'Caisses',
                        value: String(caisses.length),
                        hint: caisses.length > 0 ? 'rattachées' : 'aucune caisse',
                      },
                      {
                        label: 'Équipe',
                        value: selected.equipe === undefined ? '—' : String(selected.equipe),
                        hint: 'utilisateurs rattachés',
                      },
                    ]}
                  />
                  <dl>
                    <FactRow label="Type">{TYPE_LABEL[selected.type] ?? selected.type}</FactRow>
                    <FactRow label="Zone">{selected.zone}</FactRow>
                    <FactRow label="Responsable">{selected.responsable ?? '—'}</FactRow>
                    <FactRow label="Statut">
                      <Badge tone={STATUS_META[selected.statut].tone}>
                        {STATUS_META[selected.statut].label}
                      </Badge>
                    </FactRow>
                  </dl>
                </div>
              ),
            },
            {
              id: 'caisses',
              label: 'Caisses',
              content: (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-ink text-sm font-semibold">Caisses de l’agence</p>
                    {(isDemo || canCreateCaisse) && !caisseForm && selected.statut === 'active' ? (
                      <Button size="sm" variant="secondary" onClick={() => setCaisseForm(true)}>
                        Nouvelle caisse
                      </Button>
                    ) : null}
                  </div>
                  {caisseError ? (
                    <p
                      role="alert"
                      className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {caisseError}
                    </p>
                  ) : null}
                  {caisseDone ? (
                    <p
                      role="status"
                      className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {caisseDone}
                    </p>
                  ) : null}
                  {caisses.length === 0 && !caisseForm ? (
                    <p className="text-muted text-sm">Aucune caisse rattachée.</p>
                  ) : null}
                  {caisses.length > 0 ? (
                    <ul className="divide-hairline border-hairline divide-y rounded-lg border">
                      {caisses.map(c => (
                        <li key={c.id} className="flex items-center justify-between px-3 py-2.5">
                          <p className="text-ink text-sm font-medium">{c.name}</p>
                          <span className="text-muted text-xs">
                            {c.status === 'ouverte' ? 'Ouverte' : 'Fermée'} · plafond{' '}
                            {Number(c.cashCap).toLocaleString('fr-FR')} FCFA
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {caisseForm ? (
                    <div className="border-hairline space-y-3 rounded-lg border p-3">
                      <Input
                        label="Nom de la caisse"
                        value={caisseName}
                        onChange={e => setCaisseName(e.target.value)}
                        placeholder="Caisse principale"
                      />
                      <div className="grid grid-cols-2 gap-3">
                        <Input
                          label="Fond de caisse (FCFA)"
                          type="number"
                          value={caisseFloor}
                          onChange={e => setCaisseFloor(e.target.value)}
                        />
                        <Input
                          label="Plafond de caisse (FCFA)"
                          type="number"
                          value={caisseCap}
                          onChange={e => setCaisseCap(e.target.value)}
                        />
                      </div>
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          isLoading={caisseBusy}
                          disabled={caisseBusy}
                          onClick={() => void createCaisse()}
                        >
                          Créer la caisse
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setCaisseForm(false)}>
                          Annuler
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <div className="space-y-6">
                  {actionError ? (
                    <p
                      role="alert"
                      className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {actionError}
                    </p>
                  ) : null}
                  {actionDone ? (
                    <p
                      role="status"
                      className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {actionDone}
                    </p>
                  ) : null}

                  {action === 'transfert' ? (
                    <div className="border-hairline space-y-4 rounded-xl border p-4">
                      <p className="text-ink text-sm font-semibold">Transférer un membre</p>
                      <Select
                        label="Utilisateur à rattacher"
                        value={userId}
                        onChange={e => setUserId(e.target.value)}
                        placeholder={
                          isDemo ? 'Démo : sélection non requise' : 'Choisir un utilisateur'
                        }
                        options={
                          isDemo
                            ? [
                                { label: 'Agent de crédit (demo)', value: 'u1' },
                                { label: 'Caissier (demo)', value: 'u2' },
                              ]
                            : users.map(u => ({
                                label: `${u.email ?? u.phone ?? u.id} · ${u.structure ?? '—'}`,
                                value: u.id,
                              }))
                        }
                      />
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setAction(null)}>
                          Annuler
                        </Button>
                        <Button
                          size="sm"
                          isLoading={busy}
                          disabled={busy || (!isDemo && !userId)}
                          onClick={() => void runTransfert()}
                        >
                          Rattacher le membre
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {action === 'fermeture' ? (
                    <div className="border-danger/30 space-y-4 rounded-xl border p-4">
                      <p className="text-danger text-sm font-semibold">Fermer l’agence</p>
                      <p className="text-muted text-sm">
                        La fermeture est tracée. Les caisses et les membres doivent être réaffectés
                        avant.
                      </p>
                      <Input
                        label="Motif de fermeture (obligatoire)"
                        value={motif}
                        onChange={e => setMotif(e.target.value)}
                        placeholder="Ex. fusion avec l’agence X"
                      />
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setAction(null)}>
                          Annuler
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          isLoading={busy}
                          disabled={busy}
                          onClick={() => void runFermeture()}
                        >
                          Confirmer la fermeture
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {action === null ? (
                    <div className="space-y-8">
                      <ActionGroup
                        title="Membres"
                        empty="Aucune action sur les membres pour cette agence."
                        items={
                          (isDemo || canConfigure) && selected.statut === 'active'
                            ? [
                                {
                                  label: 'Transférer un membre',
                                  description: 'Rattacher un utilisateur à une autre agence.',
                                  onClick: () => void openTransfert(selected),
                                },
                              ]
                            : []
                        }
                      />
                      <ActionGroup
                        title="Cycle de vie"
                        empty="L’agence est déjà fermée."
                        items={
                          (isDemo || canConfigure) && selected.statut === 'active'
                            ? [
                                {
                                  label: 'Fermer l’agence',
                                  description:
                                    'Arrête l’activité de l’agence. Un motif est obligatoire.',
                                  tone: 'danger',
                                  onClick: () => setAction('fermeture'),
                                },
                              ]
                            : []
                        }
                      />
                    </div>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      ) : null}

      {/* Création */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvelle agence"
        description={
          isDemo
            ? 'Mode démo : ajout à la liste locale.'
            : 'L’agence est visible dans le sélecteur de périmètre.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={createBusy} disabled={createBusy} onClick={() => void runCreate()}>
              Créer l’agence
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {createError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {createError}
            </p>
          ) : null}
          <Input
            label="Nom"
            value={createNom}
            onChange={e => setCreateNom(e.target.value)}
            placeholder="Agence Rufisque"
          />
          <Select
            label="Type"
            value={createType}
            onChange={e => setCreateType(e.target.value)}
            options={[
              { label: 'Agence', value: 'agence' },
              { label: 'Point de service', value: 'point_service' },
            ]}
          />
          <Input
            label="Zone"
            value={createZone}
            onChange={e => setCreateZone(e.target.value)}
            placeholder="Rufisque"
          />
        </div>
      </Modal>
    </div>
  );
}
