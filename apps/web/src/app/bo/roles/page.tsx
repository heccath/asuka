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
  Select,
  type Column,
} from '../../../components/ui';
import { DetailGrid, RowAction } from '../../../components/ui/DetailGrid';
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
    permissions: [{ module: 'parametrage', action: 'configurer' }],
  },
  {
    id: 'R2',
    code: 'comptable',
    nom: 'Comptable',
    template: true,
    membres: 1,
    permissions: [{ module: 'comptabilite', action: 'lire' }],
  },
  {
    id: 'R3',
    code: 'caissier',
    nom: 'Caissier',
    template: true,
    membres: 2,
    permissions: [{ module: 'caisse', action: 'encaisser' }],
  },
  {
    id: 'R4',
    code: 'agent',
    nom: 'Agent de terrain',
    template: true,
    membres: 2,
    permissions: [{ module: 'clients', action: 'lire' }],
  },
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
  const { isDemo } = useSession();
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
      render: row => (
        <span className="tabular text-xs text-slate-500">{row.permissions.length}</span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <span className="flex items-center justify-end gap-1.5">
          <RowAction label="Permissions" onClick={() => openEditor(row)}>
            <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path d="m5.43 12.26 7.24-7.24a1.5 1.5 0 0 1 2.12 0l1.19 1.19a1.5 1.5 0 0 1 0 2.12l-7.24 7.24a1.5 1.5 0 0 1-.9.44l-2.8.46a.5.5 0 0 1-.58-.58l.46-2.8c.04-.34.18-.65.4-.9l.11.07Z" />
            </svg>
          </RowAction>
          {!row.template && row.membres === 0 ? (
            <RowAction label="Supprimer" tone="danger" onClick={() => void removeRole(row)}>
              <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M7.5 3.75A1.5 1.5 0 0 1 9 2.25h2a1.5 1.5 0 0 1 1.5 1.5v.75H16a.75.75 0 0 1 0 1.5h-.75l-.72 10.1a2.25 2.25 0 0 1-2.25 2.15h-6.56a2.25 2.25 0 0 1-2.25-2.15l-.72-10.1H4a.75.75 0 0 1 0-1.5h3.5v-.75ZM9.75 6.75a.75.75 0 0 1 .75.75v6a.75.75 0 0 1-1.5 0v-6a.75.75 0 0 1 .75-.75Zm2.25.75v6a.75.75 0 0 0 1.5 0v-6a.75.75 0 0 0-1.5 0Z"
                  clipRule="evenodd"
                />
              </svg>
            </RowAction>
          ) : null}
        </span>
      ),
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
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            Nouveau rôle
          </Button>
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
        }
      >
        {delegations.length > 0 || isDemo ? (
          <ul className="divide-y divide-slate-100">
            {(isDemo
              ? [
                  { id: 'D1', roleId: 'R4', action: 'credits.decider', maxAmount: '500000' },
                  { id: 'D2', roleId: 'R3', action: 'caisse.encaisser', maxAmount: '250000' },
                ]
              : delegations
            ).map(d => {
              const role = roles.find(r => r.id === d.roleId);
              const action = DELEGATION_ACTIONS.find(a => a.value === d.action);
              return (
                <li
                  key={d.id}
                  className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 hover:bg-slate-50"
                >
                  <span className="text-[13px] font-medium text-slate-800">
                    {role?.nom ?? d.roleId}
                  </span>
                  <span className="text-[13px] text-slate-500">{action?.label ?? d.action}</span>
                  <Badge tone="brand">{Number(d.maxAmount).toLocaleString('fr-FR')} FCFA</Badge>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">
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
          <Select
            label="Rôle"
            value={delegationRole}
            onChange={e => setDelegationRole(e.target.value)}
            options={roles.map(r => ({ value: r.id, label: r.nom }))}
          />
          <Select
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
              disabled={!createCode.trim() || !createNom.trim() || createBusy}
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
              <Button isLoading={editorBusy} onClick={() => void savePermissions()}>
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
            <div className="max-h-96 overflow-y-auto rounded-2xl border border-slate-200">
              <table className="w-full text-left">
                <thead className="sticky top-0 bg-slate-50 text-[11px] tracking-wider text-slate-400 uppercase">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Module</th>
                    {ACTIONS.map(a => (
                      <th key={a} className="px-2 py-2 text-center font-semibold">
                        {a}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {MODULES.map(module => (
                    <tr key={module} className="hover:bg-slate-50">
                      <td className="px-3 py-1.5 text-[13px] font-medium text-slate-700">
                        {module}
                      </td>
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
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail?.nom ?? 'Rôle'}
        description={
          detail ? `${detail.code} · ${detail.template ? 'template' : 'personnalisé'}` : undefined
        }
        footer={
          detail ? (
            <Button variant="secondary" onClick={() => setDetail(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-4">
            <DetailGrid
              items={[
                ['Code', detail.code],
                ['Nom', detail.nom],
                ['Origine', detail.template ? 'Template' : 'Personnalisé'],
                ['Membres', String(detail.membres)],
              ]}
            />
            <div>
              <p className="text-sm font-medium text-slate-700">
                Permissions ({detail.permissions.length})
              </p>
              {detail.permissions.length === 0 ? (
                <p className="mt-1 text-xs text-slate-400">Aucune permission attribuée.</p>
              ) : (
                <div className="mt-2 space-y-2">
                  {Object.entries(
                    detail.permissions.reduce<Record<string, string[]>>((acc, p) => {
                      (acc[p.module] ??= []).push(p.action);
                      return acc;
                    }, {})
                  ).map(([mod, acts]) => (
                    <div
                      key={mod}
                      className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                    >
                      <p className="text-xs font-semibold text-slate-600">{mod}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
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
        ) : null}
      </Modal>
    </div>
  );
}
