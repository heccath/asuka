// Rôles & permissions (P4 — point-systeme-complet.md) : éditeur RBAC. Créer un
// rôle, modifier ses permissions (cases par module/action), renommer, supprimer.
// Branché sur /api/v1/roles en mode réel ; données de démonstration en repli.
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
  SearchableSelect,
  type Column,
  ActionGroup,
  FactRow,
  RecordList,
  RecordPanel,
  StatStrip,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  fetchDelegations,
  upsertDelegationApi,
  type ApiDelegation,
} from '../../../lib/delegations';
import {
  createRoleApi,
  deleteRoleApi,
  fetchRoles,
  setRolePermissionsApi,
  type ApiRole,
} from '../../../lib/roles';

interface RoleRow {
  id: string;
  code: string;
  nom: string;
  template: boolean;
  membres: number;
  permissions: { module: string; action: string }[];
}

const DEMO_ROLES: RoleRow[] = [
  {
    id: 'R1',
    code: 'dg',
    nom: 'Directeur général',
    template: true,
    membres: 1,
    permissions: [
      ...['tableau_de_bord', 'clients', 'credits', 'epargne', 'comptabilite', 'reporting'].map(
        module => ({ module, action: 'lire' })
      ),
      { module: 'credits', action: 'approuver' },
      { module: 'recouvrement', action: 'approuver' },
      { module: 'parametrage', action: 'configurer' },
      { module: 'utilisateurs', action: 'creer' },
    ],
  },
  {
    id: 'R2',
    code: 'comptable',
    nom: 'Comptable',
    template: true,
    membres: 1,
    permissions: [
      { module: 'comptabilite', action: 'lire' },
      { module: 'comptabilite', action: 'creer' },
      { module: 'comptabilite', action: 'exporter' },
      { module: 'reporting', action: 'lire' },
      { module: 'reporting', action: 'exporter' },
    ],
  },
  {
    id: 'R3',
    code: 'caissier',
    nom: 'Caissier',
    template: true,
    membres: 2,
    permissions: [
      { module: 'caisse', action: 'lire' },
      { module: 'caisse', action: 'encaisser' },
      { module: 'remboursements', action: 'executer' },
      { module: 'clients', action: 'lire' },
    ],
  },
  {
    id: 'R4',
    code: 'agent',
    nom: 'Agent de terrain',
    template: true,
    membres: 2,
    permissions: [
      { module: 'prospects', action: 'creer' },
      { module: 'prospects', action: 'lire' },
      { module: 'clients', action: 'creer' },
      { module: 'clients', action: 'lire' },
      { module: 'demandes', action: 'creer' },
      { module: 'demandes', action: 'lire' },
      { module: 'credits', action: 'lire' },
    ],
  },
];

const DEMO_DELEGATIONS = [
  { id: 'D1', roleId: 'R1', action: 'credits.decider', maxAmount: '5000000' },
  { id: 'D2', roleId: 'R3', action: 'caisse.encaisser', maxAmount: '250000' },
];

const MODULES = [
  'tableau_de_bord',
  'prospects',
  'clients',
  'demandes',
  'credits',
  'groupes',
  'tontines',
  'epargne',
  'caisse',
  'remboursements',
  'recouvrement',
  'comptabilite',
  'reporting',
  'notifications',
  'utilisateurs',
  'roles',
  'parametrage',
];

const ACTIONS = [
  'lire',
  'creer',
  'modifier',
  'supprimer',
  'approuver',
  'executer',
  'exporter',
  'configurer',
];

export default function RolesPage() {
  const { isDemo, permissions } = useSession();
  // CH-5-PAGE (phase 4) : les actions d'écriture suivent les mêmes gates que
  // le serveur (roles.controller.ts / delegations.controller.ts) — avant
  // cette phase, les boutons étaient toujours affichés et seul le 403 serveur
  // arrêtait un utilisateur sans droit (`roles.creer`/`configurer`/`supprimer`).
  const canCreateRole =
    isDemo || permissions.some(p => p.module === 'roles' && p.action === 'creer');
  const canConfigureRoles =
    isDemo || permissions.some(p => p.module === 'roles' && p.action === 'configurer');
  const canDeleteRole =
    isDemo || permissions.some(p => p.module === 'roles' && p.action === 'supprimer');
  const [roles, setRoles] = useState<RoleRow[]>(DEMO_ROLES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createCode, setCreateCode] = useState('');
  const [createNom, setCreateNom] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editor, setEditor] = useState<RoleRow | null>(null);
  const [editorChecks, setEditorChecks] = useState<Set<string>>(new Set());
  const [editorBusy, setEditorBusy] = useState(false);
  const [editorSent, setEditorSent] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [detail, setDetail] = useState<RoleRow | null>(null);

  // Délégations (P5) — plafonds de validation par rôle.
  const [delegations, setDelegations] = useState<ApiDelegation[]>([]);
  const [delegationOpen, setDelegationOpen] = useState(false);
  const [delegationRole, setDelegationRole] = useState('');
  const [delegationAction, setDelegationAction] = useState('credits.decider');
  const [delegationMontant, setDelegationMontant] = useState('');
  const [delegationBusy, setDelegationBusy] = useState(false);
  const [delegationSent, setDelegationSent] = useState(false);
  const [delegationError, setDelegationError] = useState<string | null>(null);

  const DELEGATION_ACTIONS = [
    { value: 'credits.decider', label: 'Décider un crédit' },
    { value: 'credits.approuver', label: 'Approuver une demande' },
    { value: 'caisse.encaisser', label: 'Encaisser en caisse' },
    { value: 'caisse.decaisser', label: 'Décaisser en caisse' },
  ];

  const loadDelegations = async () => {
    if (isDemo) return;
    try {
      setDelegations(await fetchDelegations());
    } catch {
      setDelegations([]);
    }
  };

  const saveDelegation = async () => {
    const montant = Number(delegationMontant);
    if (!delegationRole || !delegationAction || !Number.isFinite(montant) || montant <= 0) return;
    setDelegationBusy(true);
    setDelegationError(null);
    try {
      if (!isDemo) {
        await upsertDelegationApi({
          roleId: delegationRole,
          action: delegationAction,
          maxAmount: montant,
        });
        setDelegations(await fetchDelegations());
      }
      setDelegationSent(true);
      setTimeout(() => setDelegationOpen(false), 1400);
    } catch (err) {
      setDelegationError(
        err instanceof ApiError ? err.message : 'Enregistrement impossible — réessayez.'
      );
    } finally {
      setDelegationBusy(false);
    }
  };

  const load = async () => {
    try {
      const list: ApiRole[] = await fetchRoles();
      setRoles(
        list.map(r => ({
          id: r.id,
          code: r.code,
          nom: r.name,
          template: r.isTemplate,
          membres: r.members,
          permissions: r.permissions,
        }))
      );
      setLiveLoaded(true);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de charger les rôles.');
    }
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      await load();
      await loadDelegations();
    })();
  }, [isDemo]);

  const createRole = async () => {
    if (!createCode.trim() || !createNom.trim()) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      if (!isDemo) {
        await createRoleApi({ code: createCode, name: createNom });
        await load();
      } else {
        setRoles(prev => [
          ...prev,
          {
            id: `R${prev.length + 1}`,
            code: createCode.toLowerCase(),
            nom: createNom,
            template: false,
            membres: 0,
            permissions: [],
          },
        ]);
      }
      setCreateOpen(false);
      setCreateCode('');
      setCreateNom('');
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible — réessayez.');
    } finally {
      setCreateBusy(false);
    }
  };

  const openEditor = (row: RoleRow) => {
    setEditor(row);
    setEditorChecks(new Set(row.permissions.map(p => `${p.module}.${p.action}`)));
    setEditorSent(false);
    setEditorError(null);
  };

  const togglePerm = (module: string, action: string) => {
    const key = `${module}.${action}`;
    setEditorChecks(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const savePermissions = async () => {
    if (!editor) return;
    setEditorBusy(true);
    setEditorError(null);
    const permissions = [...editorChecks].map(k => {
      const [module, action] = k.split('.');
      return { module, action };
    });
    try {
      if (!isDemo) {
        await setRolePermissionsApi(editor.id, permissions);
        await load();
      } else {
        setRoles(prev => prev.map(r => (r.id === editor.id ? { ...r, permissions } : r)));
      }
      setEditorSent(true);
      setTimeout(() => setEditor(null), 1400);
    } catch (err) {
      setEditorError(
        err instanceof ApiError ? err.message : 'Enregistrement impossible — réessayez.'
      );
    } finally {
      setEditorBusy(false);
    }
  };

  const removeRole = async (row: RoleRow) => {
    if (!isDemo) {
      try {
        await deleteRoleApi(row.id);
        await load();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Suppression impossible.');
      }
    } else {
      setRoles(prev => prev.filter(r => r.id !== row.id));
    }
  };

  const columns: Column<RoleRow>[] = [
    {
      key: 'code',
      header: 'Code',
      render: row => <span className="tabular text-xs">{row.code}</span>,
    },
    {
      key: 'nom',
      header: 'Rôle',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    {
      key: 'template',
      header: 'Origine',
      align: 'center',
      render: row => (
        <Badge tone={row.template ? 'neutral' : 'brand'}>
          {row.template ? 'Template' : 'Personnalisé'}
        </Badge>
      ),
    },
    { key: 'membres', header: 'Membres', align: 'center', render: row => row.membres },
    {
      key: 'permissions',
      header: 'Permissions',
      render: row => <span className="tabular text-muted text-xs">{row.permissions.length}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · IMF Dakar"
        title="Rôles & permissions"
        description={
          <>
            Éditeur RBAC — créez des rôles et réglez leurs permissions.{' '}
            {liveLoaded
              ? 'Synchronisé avec l’API.'
              : isDemo
                ? 'Mode démo : données fictives.'
                : 'Chargement…'}
          </>
        }
        actions={
          canCreateRole ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Nouveau rôle
            </Button>
          ) : undefined
        }
      />

      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <Card
        title="Rôles de l'opérateur"
        subtitle={`${roles.length} rôle(s) — clic sur une ligne pour voir le détail`}
      >
        <DataTable
          columns={columns}
          data={roles}
          rowKey={r => r.id}
          onRowClick={row => setDetail(row)}
        />
      </Card>

      {/* Délégations par montant (P5) */}
      <Card
        title="Délégations de validation"
        subtitle="Plafonds par rôle et par action — au-delà, l'action remonte au comité ou au DG."
        actions={
          canConfigureRoles ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setDelegationOpen(true);
                setDelegationRole(roles[0]?.id ?? '');
                setDelegationMontant('');
                setDelegationSent(false);
                setDelegationError(null);
              }}
            >
              Ajouter une délégation
            </Button>
          ) : undefined
        }
      >
        {delegations.length > 0 || isDemo ? (
          <DataTable
            columns={[
              {
                key: 'role',
                header: 'Rôle',
                render: d => roles.find(r => r.id === d.roleId)?.nom ?? d.roleId,
              },
              {
                key: 'action',
                header: 'Action',
                render: d => DELEGATION_ACTIONS.find(a => a.value === d.action)?.label ?? d.action,
              },
              {
                key: 'max',
                header: 'Plafond',
                align: 'right',
                render: d => (
                  <Badge tone="brand">{Number(d.maxAmount).toLocaleString('fr-FR')} FCFA</Badge>
                ),
              },
            ]}
            data={isDemo ? DEMO_DELEGATIONS : delegations}
            rowKey={d => d.id}
            pageSize={10}
          />
        ) : (
          <p className="text-muted text-sm">
            Aucune délégation — les validations suivent les règles par défaut (comité, double
            validation).
          </p>
        )}
      </Card>

      {/* Ajouter une délégation */}
      <Modal
        open={delegationOpen}
        onClose={() => setDelegationOpen(false)}
        title="Délégation de validation"
        description="Plafond par rôle et par action — tracé dans l'audit."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDelegationOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={
                !canConfigureRoles ||
                !delegationRole ||
                !delegationMontant ||
                Number(delegationMontant) <= 0 ||
                delegationBusy
              }
              isLoading={delegationBusy}
              onClick={() => void saveDelegation()}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {delegationError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {delegationError}
            </p>
          ) : null}
          {delegationSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Délégation enregistrée — audit tracé.
            </p>
          ) : null}
          <SearchableSelect
            label="Rôle"
            value={delegationRole}
            onChange={e => setDelegationRole(e.target.value)}
            options={roles.map(r => ({ value: r.id, label: r.nom }))}
          />
          <SearchableSelect
            label="Action"
            value={delegationAction}
            onChange={e => setDelegationAction(e.target.value)}
            options={DELEGATION_ACTIONS}
          />
          <Input
            label="Plafond"
            type="number"
            min={0}
            prefix="FCFA"
            value={delegationMontant}
            onChange={e => setDelegationMontant(e.target.value)}
          />
        </div>
      </Modal>

      {/* Créer un rôle */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouveau rôle"
        description="Code unique (minuscules, sans espace) — les permissions se règlent ensuite."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={!canCreateRole || !createCode.trim() || !createNom.trim() || createBusy}
              isLoading={createBusy}
              onClick={() => void createRole()}
            >
              Créer le rôle
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {createError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {createError}
            </p>
          ) : null}
          <Input
            label="Code"
            placeholder="ex. chef_agence"
            value={createCode}
            onChange={e => setCreateCode(e.target.value)}
          />
          <Input
            label="Nom"
            placeholder="ex. Chef d'agence"
            value={createNom}
            onChange={e => setCreateNom(e.target.value)}
          />
        </div>
      </Modal>

      {/* Éditeur de permissions */}
      <Modal
        open={editor !== null}
        onClose={() => setEditor(null)}
        size="lg"
        title={editor ? `Permissions — ${editor.nom}` : 'Permissions'}
        description="Cochez les permissions du rôle — le menu des membres est recalculé automatiquement."
        footer={
          editor ? (
            <>
              <Button variant="secondary" onClick={() => setEditor(null)}>
                Annuler
              </Button>
              <Button
                disabled={!canConfigureRoles}
                isLoading={editorBusy}
                onClick={() => void savePermissions()}
              >
                Enregistrer
              </Button>
            </>
          ) : null
        }
      >
        {editor ? (
          <div className="space-y-4">
            {editorError ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {editorError}
              </p>
            ) : null}
            {editorSent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
              >
                Permissions enregistrées — audit tracé.
              </p>
            ) : null}
            <div className="border-hairline max-h-96 overflow-y-auto rounded-2xl border">
              <table className="w-full text-left">
                <thead className="bg-elevated text-muted sticky top-0 text-[11px]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Module</th>
                    {ACTIONS.map(a => (
                      <th key={a} className="px-2 py-2 text-center font-semibold">
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-hairline divide-y">
                  {MODULES.map(module => (
                    <tr key={module} className="hover:bg-elevated">
                      <td className="text-ink px-3 py-1.5 text-[13px] font-medium">{module}</td>
                      {ACTIONS.map(action => {
                        const key = `${module}.${action}`;
                        return (
                          <td key={action} className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              aria-label={`${module}.${action}`}
                              checked={editorChecks.has(key)}
                              onChange={() => togglePerm(module, action)}
                              className="size-4 accent-violet-600"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Détail du rôle */}
      {detail ? (
        <RecordPanel
          open
          onClose={() => setDetail(null)}
          title={detail.nom}
          subtitle={`${detail.code} · ${detail.template ? 'modèle' : 'personnalisé'}`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <div className="space-y-6">
                  <StatStrip
                    ariaLabel="Indicateurs du rôle"
                    items={[
                      {
                        label: 'Permissions',
                        value: String(detail.permissions.length),
                        hint: `sur ${MODULES.length * ACTIONS.length} possibles`,
                      },
                      {
                        label: 'Modules',
                        value: String(new Set(detail.permissions.map(p => p.module)).size),
                        hint: 'domaines accessibles',
                      },
                      {
                        label: 'Validations',
                        value: String(
                          detail.permissions.filter(p =>
                            ['approuver', 'executer'].includes(p.action)
                          ).length
                        ),
                        hint: 'approuver ou exécuter',
                      },
                      { label: 'Membres', value: String(detail.membres), hint: 'utilisateurs' },
                    ]}
                  />
                  <dl>
                    <FactRow label="Code">{detail.code}</FactRow>
                    <FactRow label="Origine">{detail.template ? 'Modèle' : 'Personnalisé'}</FactRow>
                  </dl>
                  <div>
                    <p className="text-ink mb-2 text-sm font-semibold">Délégations de validation</p>
                    <RecordList
                      ariaLabel="Délégations du rôle"
                      empty="Aucune délégation : les validations suivent les règles par défaut."
                      items={(isDemo ? DEMO_DELEGATIONS : delegations)
                        .filter(d => d.roleId === detail.id)
                        .map(d => ({
                          key: d.id,
                          title:
                            DELEGATION_ACTIONS.find(a => a.value === d.action)?.label ?? d.action,
                          trailing: (
                            <Badge tone="brand">
                              {Number(d.maxAmount).toLocaleString('fr-FR')} FCFA
                            </Badge>
                          ),
                        }))}
                    />
                  </div>
                  <div>
                    <p className="text-ink text-sm font-semibold">Permissions accordées</p>
                    {detail.permissions.length === 0 ? (
                      <p className="text-muted mt-2 text-sm">Aucune permission attribuée.</p>
                    ) : (
                      <div className="mt-3 space-y-2">
                        {Object.entries(
                          detail.permissions.reduce<Record<string, string[]>>((acc, p) => {
                            (acc[p.module] ??= []).push(p.action);
                            return acc;
                          }, {})
                        ).map(([mod, acts]) => (
                          <div key={mod} className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-ink w-32 shrink-0 font-medium">{mod}</span>
                            <div className="flex flex-wrap gap-1">
                              {acts.map(a => (
                                <Badge key={a} tone="success">
                                  {a}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <ActionGroup
                  title="Rôle"
                  items={[
                    {
                      label: 'Modifier les permissions',
                      description: canConfigureRoles
                        ? 'Choisir ce que ce rôle peut lire, créer, modifier ou valider.'
                        : 'Indisponible : permission roles.configurer requise.',
                      disabled: !canConfigureRoles,
                      onClick: () => {
                        const target = detail;
                        setDetail(null);
                        openEditor(target);
                      },
                    },
                    {
                      label: 'Supprimer le rôle',
                      description: !canDeleteRole
                        ? 'Indisponible : permission roles.supprimer requise.'
                        : detail.template || detail.membres > 0
                          ? 'Indisponible : un modèle ou un rôle attribué à des utilisateurs ne se supprime pas.'
                          : 'Le rôle est retiré. Action définitive.',
                      tone: 'danger',
                      disabled: !canDeleteRole || detail.template || detail.membres > 0,
                      onClick: () => {
                        const target = detail;
                        setDetail(null);
                        void removeRole(target);
                      },
                    },
                  ]}
                />
              ),
            },
          ]}
        />
      ) : null}
    </div>
  );
}
