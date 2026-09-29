'use client';

// Section Rôles & profils : les profils provisionnés à la création (clonés des
// templates 0014) + création de profils personnalisés avec leurs permissions
// (RBAC — migration 0034).
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Button, Card, Input } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import {
  createTenantRoleApi,
  fetchTenantRoles,
  RBAC_ACTION_LABEL,
  RBAC_ACTIONS,
  RBAC_MODULES,
  RBAC_MODULE_LABEL,
  type ApiTenantRole,
} from '../../../../../lib/platform-operators';
import { ROLE_LABEL, type TenantRow } from '../../shared';

interface RolesSectionProps {
  tenant: TenantRow | null;
}

const DEMO_ROLES: ApiTenantRole[] = [
  {
    id: 'R1',
    code: 'dg',
    name: 'Directeur général',
    is_template: true,
    permissions: [
      { module: 'credits', action: 'approuver' },
      { module: 'reporting', action: 'exporter' },
      { module: 'caisse', action: 'cloturer' },
    ],
    members: 1,
  },
  {
    id: 'R2',
    code: 'caissier',
    name: 'Caissier',
    is_template: true,
    permissions: [
      { module: 'caisse', action: 'encaisser' },
      { module: 'caisse', action: 'ouvrir' },
      { module: 'epargne', action: 'creer' },
    ],
    members: 2,
  },
  {
    id: 'R3',
    code: 'audit_interne',
    name: 'Audit interne',
    is_template: false,
    permissions: [
      { module: 'clients', action: 'lire' },
      { module: 'credits', action: 'lire' },
      { module: 'reporting', action: 'exporter' },
    ],
    members: 0,
  },
];

export function RolesSection({ tenant }: RolesSectionProps) {
  const { isDemo } = useSession();
  const [roles, setRoles] = useState<ApiTenantRole[]>(isDemo ? DEMO_ROLES : []);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const permKey = (module: string, action: string) => `${module}:${action}`;

  useEffect(() => {
    if (!tenant || isDemo) return;
    const t = tenant;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const list = await fetchTenantRoles(t.id);
        if (cancelled) return;
        setRoles(list);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement des profils impossible.');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [tenant, isDemo]);

  if (!tenant) return null;

  const refresh = async () => {
    try {
      setRoles(await fetchTenantRoles(tenant.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rechargement des profils impossible.');
    }
  };

  const togglePerm = (key: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleModule = (module: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      const allOn = RBAC_ACTIONS.every(a => next.has(permKey(module, a)));
      for (const action of RBAC_ACTIONS) {
        if (allOn) next.delete(permKey(module, action));
        else next.add(permKey(module, action));
      }
      return next;
    });
  };

  const create = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    setSent(false);
    setError(null);
    try {
      const permissions = [...selected].map(k => {
        const [module, action] = k.split(':');
        return { module, action };
      });
      if (!isDemo) {
        await createTenantRoleApi(tenant.id, {
          code: code.trim(),
          name: name.trim(),
          permissions,
        });
        await refresh();
      } else {
        setRoles(prev => [
          ...prev,
          {
            id: `R${Date.now()}`,
            code: code.trim().toLowerCase(),
            name: name.trim(),
            is_template: false,
            permissions,
            members: 0,
          },
        ]);
      }
      setCode('');
      setName('');
      setSelected(new Set());
      setFormOpen(false);
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création du profil impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card
        title="Créer un profil personnalisé"
        subtitle="composez les droits (module + action) de ce profil"
      >
        <div className="flex items-start justify-between gap-4">
          <p className="text-sm text-slate-400">
            En plus des profils provisionnés, créez des profils adaptés à l&apos;organisation de
            l&apos;opérateur (audit interne, chargé de clientèle…).
          </p>
          <Button variant="secondary" onClick={() => setFormOpen(v => !v)}>
            {formOpen ? 'Fermer' : '+ Créer un profil'}
          </Button>
        </div>

        {formOpen ? (
          <div className="mt-4 space-y-4 rounded-2xl border border-white/10 p-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Input
                label="Code (identifiant unique)"
                placeholder="audit_interne"
                value={code}
                onChange={e => setCode(e.target.value)}
              />
              <Input
                label="Nom du profil"
                placeholder="Audit interne"
                value={name}
                onChange={e => setName(e.target.value)}
              />
            </div>

            <div>
              <p className="mb-2 text-sm font-medium text-slate-300">
                Permissions — cochez les actions par module
              </p>
              <div className="grid gap-2 lg:grid-cols-2">
                {RBAC_MODULES.map(module => {
                  const allOn = RBAC_ACTIONS.every(a => selected.has(permKey(module, a)));
                  const someOn = RBAC_ACTIONS.some(a => selected.has(permKey(module, a)));
                  return (
                    <div key={module} className="rounded-xl border border-white/10 p-3">
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={allOn}
                          ref={el => {
                            if (el) el.indeterminate = someOn && !allOn;
                          }}
                          onChange={() => toggleModule(module)}
                          className="accent-primary-600"
                        />
                        <span className="text-sm font-medium text-slate-300">
                          {RBAC_MODULE_LABEL[module]}
                        </span>
                      </label>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {RBAC_ACTIONS.map(action => {
                          const key = permKey(module, action);
                          const on = selected.has(key);
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => togglePerm(key)}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                                on
                                  ? 'border-primary-300 bg-primary-500/10 text-primary-300'
                                  : 'border-white/10 bg-slate-950 text-slate-400 hover:border-slate-700'
                              }`}
                            >
                              {RBAC_ACTION_LABEL[action]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {error ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {error}
              </p>
            ) : null}
            <div className="flex items-center gap-3">
              <Button
                variant="primary"
                isLoading={busy}
                disabled={busy || !code.trim() || !name.trim() || selected.size === 0}
                onClick={() => void create()}
              >
                Créer le profil
              </Button>
              {sent ? <p className="text-sm text-emerald-600">✓ Profil créé</p> : null}
            </div>
          </div>
        ) : null}
      </Card>

      <Card title="Rôles & profils de l'opérateur">
        {roles.length === 0 ? (
          <p className="px-2.5 py-3 text-sm text-slate-400">
            {isDemo ? 'Aucun profil — créez vos profils personnalisés.' : 'Chargement…'}
          </p>
        ) : (
          <ul className="divide-y divide-white/10">
            {roles.map(role => (
              <li key={role.id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-medium text-slate-200">
                        {role.is_template ? (ROLE_LABEL[role.code] ?? role.name) : role.name}
                      </p>
                      {role.is_template ? (
                        <Badge tone="success">provisionné</Badge>
                      ) : (
                        <Badge tone="brand">personnalisé</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {role.members} utilisateur{role.members > 1 ? 's' : ''} ·{' '}
                      {role.permissions.length} permission
                      {role.permissions.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  <code className="rounded-lg bg-slate-900 px-2 py-1 font-mono text-xs text-slate-400">
                    {role.code}
                  </code>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {role.permissions.slice(0, 8).map(p => (
                    <Badge key={`${p.module}:${p.action}`} tone="neutral">
                      {RBAC_MODULE_LABEL[p.module] ?? p.module} ·{' '}
                      {RBAC_ACTION_LABEL[p.action] ?? p.action}
                    </Badge>
                  ))}
                  {role.permissions.length > 8 ? (
                    <Badge tone="neutral">+{role.permissions.length - 8}…</Badge>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
