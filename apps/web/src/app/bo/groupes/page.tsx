// Groupes solidaires (E2 — point-systeme-complet.md) : constitution du groupe
// (3-20 membres, caution solidaire), suivi des membres et clôture. Branché sur
// /api/v1/groups en mode réel ; données de démonstration en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { GroupMembersPanel, ROLE_LABELS } from '../../../components/groupes/GroupMembersPanel';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  SearchableSelect,
  StatCard,
  type Column,
  ActionGroup,
  FactRow,
  RecordPanel,
  StatStrip,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  closeGroupApi,
  createGroupApi,
  fetchGroupDetail,
  fetchGroups,
  type ApiGroup,
  type ApiGroupMember,
} from '../../../lib/groups';
import { fetchProducts, type ApiProduct } from '../../../lib/products';

interface GroupeRow {
  id: string;
  nom: string;
  membres: number;
  statut: 'actif' | 'cloture';
  /** Renseignés en démo ; l'API ne les expose pas dans la liste. */
  agence?: string;
  encours?: number;
  prochaineReunion?: string;
}

const DEMO_GROUPES: GroupeRow[] = [
  {
    id: 'GR-201',
    nom: 'Solidarité Médina',
    membres: 8,
    statut: 'actif',
    agence: 'Agence Dakar — Médina',
    encours: 2_400_000,
    prochaineReunion: 'Lundi 24 nov.',
  },
  {
    id: 'GR-202',
    nom: 'Femmes de Pikine',
    membres: 10,
    statut: 'actif',
    agence: 'Agence Pikine',
    encours: 3_150_000,
    prochaineReunion: 'Mardi 25 nov.',
  },
  {
    id: 'GR-203',
    nom: 'Entrepreneurs Guédiawaye',
    membres: 6,
    statut: 'actif',
    agence: 'Siège — Dakar Plateau',
    encours: 1_200_000,
    prochaineReunion: 'Jeudi 27 nov.',
  },
  {
    id: 'GR-204',
    nom: 'Tisserands Thiès',
    membres: 7,
    statut: 'cloture',
    agence: 'Agence Thiès',
    encours: 0,
    prochaineReunion: '—',
  },
];

const DEMO_MEMBER_NAMES = [
  ['DIALLO', 'Awa'],
  ['SARR', 'Aïssatou'],
  ['FALL', 'Ibrahima'],
  ['NDIAYE', 'Fatou'],
  ['BA', 'Ousmane'],
  ['SOW', 'Mariama'],
  ['GUEYE', 'Cheikh'],
  ['DIOP', 'Khady'],
  ['MBAYE', 'Moussa'],
  ['THIAM', 'Ndèye'],
];

/** Membres fictifs d'un groupe : autant que `count`, rôles de bureau sur les deux premiers. */
function demoMembers(count: number): ApiGroupMember[] {
  return Array.from({ length: count }, (_, i) => {
    const [lastName, firstName] = DEMO_MEMBER_NAMES[i % DEMO_MEMBER_NAMES.length] ?? ['', ''];
    return {
      id: `m${i + 1}`,
      clientId: `c${i + 1}`,
      role: i === 0 ? 'president' : i === 1 ? 'tresorier' : null,
      joinedAt: '2026-01-05',
      status: 'actif',
      lastName,
      firstName,
      phone: `+221 77 ${String(100 + i).padStart(3, '0')} ${String(10 + i).padStart(2, '0')} ${String(20 + i).padStart(2, '0')}`,
    };
  });
}

const fmtM = (v: number): string =>
  (v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

const STATUS_META: Record<GroupeRow['statut'], { label: string; tone: 'success' | 'neutral' }> = {
  actif: { label: 'Actif', tone: 'success' },
  cloture: { label: 'Clôturé', tone: 'neutral' },
};

export default function GroupesPage() {
  const { isDemo, permissions } = useSession();
  const canCreate = permissions.some(p => p.module === 'groupes' && p.action === 'creer');
  const canModify = permissions.some(p => p.module === 'groupes' && p.action === 'modifier');
  const [groupes, setGroupes] = useState<GroupeRow[]>(DEMO_GROUPES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modale de constitution.
  const [createOpen, setCreateOpen] = useState(false);
  const [createNom, setCreateNom] = useState('');
  const [products, setProducts] = useState<ApiProduct[]>([]);
  const [productId, setProductId] = useState('');
  const [membersText, setMembersText] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Modale de détail.
  const [selected, setSelected] = useState<GroupeRow | null>(null);
  const [detail, setDetail] = useState<{ members: ApiGroupMember[]; cycles: number } | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const list: ApiGroup[] = await fetchGroups();
        setGroupes(
          list.map(g => ({
            id: g.id,
            nom: g.name,
            membres: g.members,
            statut: g.status === 'actif' ? 'actif' : 'cloture',
          }))
        );
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les groupes.');
      } finally {
        // Phase 9 (fin-F1/G3) : posé même en cas d'échec — sinon l'écran
        // reste indéfiniment en état "chargement".
        setLiveLoaded(true);
      }
    })();
  }, [isDemo]);

  const openCreate = async () => {
    setCreateOpen(true);
    setCreateError(null);
    setMembersText('');
    setProductId('');
    setCreateNom('');
    if (!isDemo && products.length === 0) {
      try {
        const all = await fetchProducts();
        setProducts(all.filter(p => p.type === 'credit_groupe' && p.status === 'actif'));
      } catch (err) {
        setCreateError(
          err instanceof ApiError ? err.message : 'Impossible de charger les produits.'
        );
      }
    }
  };

  const createGroup = async () => {
    if (isDemo) {
      setGroupes(prev => [
        {
          id: `GR-${Math.random().toString(16).slice(2, 6)}`,
          nom: createNom,
          membres: 3,
          statut: 'actif',
        },
        ...prev,
      ]);
      setCreateOpen(false);
      return;
    }
    const ids = membersText
      .split(/[\s,;]+/)
      .map(s => s.trim())
      .filter(Boolean);
    if (!createNom.trim()) {
      setCreateError('Le nom du groupe est requis.');
      return;
    }
    if (!productId) {
      setCreateError('Choisissez un produit de crédit groupe.');
      return;
    }
    if (ids.length < 3) {
      setCreateError('Un groupe solidaire compte au moins 3 membres (identifiants clients).');
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      await createGroupApi({
        name: createNom.trim(),
        productId,
        members: ids.map(clientId => ({ clientId })),
      });
      setCreateOpen(false);
      const list = await fetchGroups();
      setGroupes(
        list.map(g => ({
          id: g.id,
          nom: g.name,
          membres: g.members,
          statut: g.status === 'actif' ? 'actif' : 'cloture',
        }))
      );
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setCreateBusy(false);
    }
  };

  const openDetail = async (row: GroupeRow) => {
    setSelected(row);
    setDetail(null);
    setDetailError(null);
    if (isDemo) {
      setDetail({ members: demoMembers(row.membres), cycles: row.statut === 'cloture' ? 2 : 1 });
      return;
    }
    try {
      const g = await fetchGroupDetail(row.id);
      setDetail({ members: g.memberRows, cycles: g.cycles.length });
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Détail indisponible.');
    }
  };

  const refreshDetail = async () => {
    if (!selected) return;
    try {
      const g = await fetchGroupDetail(selected.id);
      setDetail({ members: g.memberRows, cycles: g.cycles.length });
      const list = await fetchGroups();
      setGroupes(
        list.map(x => ({
          id: x.id,
          nom: x.name,
          membres: x.members,
          statut: x.status === 'actif' ? 'actif' : 'cloture',
        }))
      );
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Détail indisponible.');
    }
  };

  const closeGroup = async () => {
    if (!selected || isDemo) return;
    try {
      await closeGroupApi(selected.id);
      setSelected(null);
      const list = await fetchGroups();
      setGroupes(
        list.map(g => ({
          id: g.id,
          nom: g.name,
          membres: g.members,
          statut: g.status === 'actif' ? 'actif' : 'cloture',
        }))
      );
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Clôture impossible.');
    }
  };

  const actifs = groupes.filter(g => g.statut === 'actif').length;
  const membresTotal = groupes.reduce((sum, g) => sum + g.membres, 0);

  const columns: Column<GroupeRow>[] = [
    {
      key: 'nom',
      header: 'Groupe',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    { key: 'agence', header: 'Agence', render: row => row.agence ?? '—' },
    { key: 'membres', header: 'Membres', align: 'center', render: row => row.membres },
    {
      key: 'encours',
      header: 'Encours',
      align: 'right',
      render: row => (row.encours === undefined ? '—' : `${fmtM(row.encours)} M FCFA`),
    },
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
        eyebrow="Back-office · Groupes solidaires"
        title="Groupes solidaires"
        description="Crédits de groupe avec caution solidaire — constitution (3 à 20 membres), rôles et suivi (US-C-08 → 10)."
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
          label="Groupes actifs"
          value={String(actifs)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Membres couverts" value={String(membresTotal)} tone="success" />
        <StatCard label="Groupes clôturés" value={String(groupes.length - actifs)} tone="neutral" />
        <StatCard label="Caution solidaire" value="Oui" hint="règle du groupe" tone="warning" />
      </div>

      <Card
        title="Groupes en cours"
        subtitle={liveLoaded ? 'Données API' : '4 groupes de démonstration'}
        actions={
          (isDemo || canCreate) && (
            <Button size="sm" onClick={() => void openCreate()}>
              Nouveau groupe
            </Button>
          )
        }
      >
        <DataTable
          columns={columns}
          data={groupes}
          loading={!isDemo && !liveLoaded}
          rowKey={r => r.id}
          emptyMessage="Aucun groupe solidaire."
          onRowClick={row => void openDetail(row)}
        />
      </Card>

      {/* Constitution du groupe */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Constituer un groupe solidaire"
        description={
          isDemo
            ? 'Mode démo : le groupe est ajouté à la liste locale.'
            : 'Choisissez un produit de crédit groupe et listez les identifiants des clients (3 à 20).'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={createBusy} disabled={createBusy} onClick={() => void createGroup()}>
              Créer le groupe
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
            label="Nom du groupe"
            value={createNom}
            onChange={e => setCreateNom(e.target.value)}
            placeholder="Solidarité Médina"
          />
          {!isDemo && (
            <SearchableSelect
              label="Produit crédit groupe"
              value={productId}
              onChange={e => setProductId(e.target.value)}
              placeholder={
                products.length === 0 ? 'Aucun produit credit_groupe actif' : 'Choisir un produit'
              }
              options={products.map(p => ({ label: `${p.code} · ${p.name}`, value: p.id }))}
            />
          )}
          <Input
            label="Membres (identifiants clients, un par ligne)"
            value={membersText}
            onChange={e => setMembersText(e.target.value)}
            placeholder={'3 à 20 identifiants clients'}
            hint="Les identifiants sont visibles dans le dossier client."
          />
        </div>
      </Modal>

      {/* Fiche d'un groupe : aperçu, membres et gestion séparés */}
      {selected ? (
        <RecordPanel
          open
          onClose={() => setSelected(null)}
          title={`Groupe ${selected.nom}`}
          subtitle={`${selected.membres} membre(s) · caution solidaire`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <div className="space-y-6">
                  <StatStrip
                    ariaLabel="Indicateurs du groupe"
                    items={[
                      {
                        label: 'Membres',
                        value: String(selected.membres),
                        hint: 'entre 3 et 20 permis',
                      },
                      {
                        label: 'Encours',
                        value: selected.encours === undefined ? '—' : fmtM(selected.encours),
                        unit: selected.encours === undefined ? undefined : 'M FCFA',
                        hint: 'crédits du groupe en cours',
                      },
                      {
                        label: 'Cycles',
                        value: detail ? String(detail.cycles) : '—',
                        hint: 'depuis la constitution',
                      },
                      {
                        label: 'Caution solidaire',
                        value: 'Oui',
                        hint: 'chaque membre répond des autres',
                      },
                    ]}
                  />
                  <dl>
                    <FactRow label="Agence">{selected.agence ?? '—'}</FactRow>
                    <FactRow label="Prochaine réunion">{selected.prochaineReunion ?? '—'}</FactRow>
                    <FactRow label="Statut">
                      {selected.statut === 'actif' ? 'Actif' : 'Clôturé'}
                    </FactRow>
                  </dl>
                </div>
              ),
            },
            {
              id: 'membres',
              label: 'Membres',
              content: (
                <div className="space-y-3">
                  {detailError ? (
                    <p
                      role="alert"
                      className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
                    >
                      {detailError}
                    </p>
                  ) : null}
                  {detail ? (
                    <>
                      <p className="text-muted text-xs">{detail.cycles} cycle(s)</p>
                      {isDemo ? (
                        <ul className="divide-hairline border-hairline divide-y rounded-xl border">
                          {detail.members.map(m => (
                            <li key={m.id} className="flex items-center justify-between px-3 py-2">
                              <div>
                                <p className="text-ink text-sm font-medium">
                                  {m.lastName} {m.firstName}
                                </p>
                                <p className="text-muted text-xs">{m.phone}</p>
                              </div>
                              <span className="text-muted text-xs">
                                {ROLE_LABELS[m.role ?? ''] ?? 'Membre'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : selected ? (
                        <GroupMembersPanel
                          groupId={selected.id}
                          members={detail.members}
                          canModify={canModify}
                          editable={selected.statut === 'actif'}
                          onChanged={() => void refreshDetail()}
                        />
                      ) : null}
                    </>
                  ) : (
                    <p className="text-muted text-sm">Chargement du détail…</p>
                  )}
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <ActionGroup
                  title="Cycle de vie"
                  empty={
                    isDemo
                      ? 'Disponible avec des données réelles.'
                      : 'Le groupe est déjà clôturé, ou vous n’avez pas la permission.'
                  }
                  items={
                    !isDemo && canModify && selected.statut === 'actif'
                      ? [
                          {
                            label: 'Clôturer le groupe',
                            description:
                              'Le groupe ne reçoit plus de membres ni de crédits. Action tracée.',
                            tone: 'danger',
                            onClick: () => void closeGroup(),
                          },
                        ]
                      : []
                  }
                />
              ),
            },
          ]}
        />
      ) : null}
    </div>
  );
}
