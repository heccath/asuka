'use client';

// Section Utilisateurs : comptes de l'opérateur + création (migration 0032).
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Button, Card, DataTable, Input, Modal, Select } from '../../../../../components/ui';
import { DetailGrid, RowAction } from '../../../../../components/ui/DetailGrid';
import { ApiError } from '../../../../../lib/api';
import { startImpersonation } from '../../../../../lib/auth';
import {
  createTenantUserApi,
  fetchTenantDetail,
  fetchTenantUsers,
} from '../../../../../lib/platform-operators';
import { ROLE_LABEL, ROLE_OPTIONS, type TenantRow } from '../../shared';

interface UsersSectionProps {
  tenant: TenantRow | null;
}

const DEMO_USERS: Awaited<ReturnType<typeof fetchTenantUsers>> = [
  {
    id: 'U1',
    email: 'dg@soleil.imf',
    firstName: 'Mamadou',
    lastName: 'Ndiaye',
    level: 'operateur',
    status: 'actif',
    last_login_at: '2026-08-14T09:12:00Z',
    created_at: '2026-08-01T08:00:00Z',
    structure_name: 'Siège social',
    structure_type: 'siege',
    roles: ['dg'],
  },
  {
    id: 'U2',
    email: 'comptable@soleil.imf',
    firstName: 'Awa',
    lastName: 'Cissé',
    level: 'operateur',
    status: 'actif',
    last_login_at: null,
    created_at: '2026-08-01T08:05:00Z',
    structure_name: 'Siège social',
    structure_type: 'siege',
    roles: ['comptable'],
  },
];

export function UsersSection({ tenant }: UsersSectionProps) {
  const { isDemo, user: sessionUser } = useSession();
  const currentEmail = sessionUser?.email ?? '';
  const [users, setUsers] = useState<Awaited<ReturnType<typeof fetchTenantUsers>>>(
    isDemo ? DEMO_USERS : []
  );
  const [structures, setStructures] = useState<
    { id: string; name: string; type: string; zone: string | null }[]
  >(
    isDemo
      ? [
          { id: 'S1', name: 'Siège social', type: 'siege', zone: null },
          { id: 'S2', name: 'Agence Pikine', type: 'agence', zone: 'Dakar' },
        ]
      : []
  );
  const [error, setError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [structureId, setStructureId] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  // Impersonation (migration 0036).
  const [toImpersonate, setToImpersonate] = useState<{
    id: string;
    email: string;
    firstName?: string | null;
    lastName?: string | null;
    roles: string[];
  } | null>(null);
  const [impMotif, setImpMotif] = useState('');
  const [impBusy, setImpBusy] = useState(false);
  const [impError, setImpError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenant) return;
    const t = tenant;
    if (isDemo) return;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const [usrs, detail] = await Promise.all([fetchTenantUsers(t.id), fetchTenantDetail(t.id)]);
        if (cancelled) return;
        setUsers(usrs);
        setStructures(
          (Array.isArray(detail.structures) ? detail.structures : []).map(s => {
            const raw = s as { id?: unknown; name?: unknown; type?: unknown; zone?: unknown };
            return {
              id: String(raw.id ?? ''),
              name: String(raw.name ?? ''),
              type: String(raw.type ?? ''),
              zone: typeof raw.zone === 'string' ? raw.zone : null,
            };
          })
        );
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement des comptes impossible.');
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
      setUsers(await fetchTenantUsers(tenant.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rechargement des comptes impossible.');
    }
  };

  const create = async () => {
    if (roles.length === 0) return;
    setBusy(true);
    setSent(false);
    setError(null);
    try {
      if (!isDemo) {
        await createTenantUserApi(tenant.id, {
          structureId,
          email: email.trim(),
          password,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          roleCodes: roles,
        });
        await refresh();
      } else {
        setUsers(prev => [
          ...prev,
          {
            id: `U${Date.now()}`,
            email: email.trim(),
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            level: 'operateur',
            status: 'actif',
            last_login_at: null,
            created_at: new Date().toISOString(),
            structure_name: structures[0]?.name ?? 'Siège social',
            structure_type: 'agence',
            roles,
          },
        ]);
      }
      setEmail('');
      setPassword('');
      setFirstName('');
      setLastName('');
      setRoles([]);
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création du compte impossible.');
    } finally {
      setBusy(false);
    }
  };

  const confirmImpersonate = async () => {
    if (!toImpersonate) return;
    if (!impMotif.trim()) {
      setImpError("Le motif est obligatoire pour ouvrir une session d'impersonation.");
      return;
    }
    if (impBusy) return;
    setImpBusy(true);
    setImpError(null);
    try {
      const result = await startImpersonation(toImpersonate.id, impMotif.trim());
      window.location.href = result.user.level === 'plateforme' ? '/pf' : '/bo';
    } catch (err) {
      setImpError(
        err instanceof ApiError ? err.message : "Impossible d'ouvrir la session d'impersonation."
      );
    } finally {
      setImpBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Nouveau compte" subtitle="accès immédiat au portail opérateur">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Input
            label="Nom (famille)"
            placeholder="ex. Ndiaye"
            value={lastName}
            onChange={e => setLastName(e.target.value)}
            autoComplete="family-name"
          />
          <Input
            label="Prénom(s)"
            placeholder="ex. Mamadou"
            value={firstName}
            onChange={e => setFirstName(e.target.value)}
            autoComplete="given-name"
          />
          <Input
            label="Email"
            placeholder="comptable@operateur.imf"
            value={email}
            onChange={e => setEmail(e.target.value)}
          />
          <Input
            label="Mot de passe"
            type="password"
            placeholder="8 caractères minimum"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          <Select
            label="Structure de rattachement"
            value={structureId}
            onChange={e => setStructureId(e.target.value)}
            placeholder={
              structures.length === 0
                ? "Aucune structure — créez une agence d'abord"
                : 'Choisir une structure'
            }
            options={structures.map(s => ({
              value: s.id,
              label: `${s.name}${s.type === 'siege' ? ' — Siège (direction)' : s.zone ? ` — ${s.zone}` : ''}`,
            }))}
          />
          <div className="lg:col-span-3">
            <p className="mb-1.5 text-sm font-medium text-slate-300">Profils (un ou plusieurs)</p>
            {roles.includes('dg') &&
            structureId &&
            structures.find(s => s.id === structureId)?.type !== 'siege' ? (
              <p className="border-warning/20 bg-warning-bg text-warning mb-2 rounded-xl border px-3 py-2 text-xs font-medium">
                Le directeur général se rattache au siège (avec l&apos;opérateur) — sélectionnez la
                structure siège.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {ROLE_OPTIONS.map(role => (
                <label
                  key={role}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    roles.includes(role)
                      ? 'border-primary-300 bg-primary-500/10 text-primary-300'
                      : 'border-white/10 bg-slate-950 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={roles.includes(role)}
                    onChange={() =>
                      setRoles(prev =>
                        prev.includes(role) ? prev.filter(r => r !== role) : [...prev, role]
                      )
                    }
                    className="accent-primary-600"
                  />
                  {ROLE_LABEL[role] ?? role}
                </label>
              ))}
            </div>
          </div>
        </div>
        {error ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger mt-4 rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex items-center gap-3">
          <Button
            variant="primary"
            isLoading={busy}
            disabled={
              busy ||
              !firstName.trim() ||
              !lastName.trim() ||
              !email.trim() ||
              !password ||
              roles.length === 0
            }
            onClick={() => void create()}
          >
            Créer le compte
          </Button>
          {sent ? (
            <p className="text-sm text-emerald-600">
              ✓ Compte créé — accès immédiat au portail opérateur
            </p>
          ) : null}
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Les comptes sont rattachés à une agence (structure) — créez vos agences dans la section
          Structure avant les utilisateurs. Le directeur général est rattaché au siège de
          l&apos;opérateur.
        </p>
      </Card>

      <Card title="Comptes de l'opérateur">
        <DataTable
          columns={[
            {
              key: 'lastName',
              header: 'Nom',
              render: r => <span className="font-medium">{r.lastName || '—'}</span>,
            },
            { key: 'firstName', header: 'Prénom', render: r => r.firstName || '—' },
            {
              key: 'email',
              header: 'Email',
              render: r => <span className="font-medium">{r.email}</span>,
            },
            { key: 'structure', header: 'Structure', render: r => r.structure_name ?? '—' },
            {
              key: 'roles',
              header: 'Profils',
              render: r => (
                <span className="flex flex-wrap gap-1">
                  {r.roles.map(role => (
                    <Badge key={role} tone="neutral">
                      {ROLE_LABEL[role] ?? role}
                    </Badge>
                  ))}
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Statut',
              align: 'center',
              render: r => (
                <Badge tone={r.status === 'actif' ? 'success' : 'danger'}>{r.status}</Badge>
              ),
            },
            {
              key: 'actions',
              header: '',
              align: 'right',
              render: r =>
                r.email === currentEmail ? null : (
                  <RowAction
                    label="Se connecter"
                    onClick={() => {
                      setToImpersonate({
                        id: r.id,
                        email: r.email,
                        firstName: r.firstName,
                        lastName: r.lastName,
                        roles: r.roles,
                      });
                      setImpMotif('');
                      setImpError(null);
                    }}
                  >
                    <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
                      <path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-4.5 7a4.5 4.5 0 0 1 9 0 .75.75 0 0 1-.75.75h-7.5A.75.75 0 0 1 2.5 15Zm10.5-1.25a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75-2.5h2.25a.75.75 0 0 0 0-1.5h-2.25a.75.75 0 0 0 0 1.5Z" />
                    </svg>
                  </RowAction>
                ),
            },
          ]}
          data={users}
          rowKey={r => r.id}
          emptyMessage="Aucun compte — créez les utilisateurs initiaux de l'opérateur."
        />
      </Card>

      <Modal
        open={!!toImpersonate}
        onClose={() => setToImpersonate(null)}
        title={`Se connecter en tant que ${[toImpersonate?.lastName, toImpersonate?.firstName].filter(Boolean).join(' ') || (toImpersonate?.email ?? '')}`}
      >
        <DetailGrid
          items={[
            ['Nom', toImpersonate?.lastName ?? ''],
            ['Prénom', toImpersonate?.firstName ?? ''],
            ['Email', toImpersonate?.email ?? ''],
            [
              'Profils',
              (toImpersonate?.roles ?? []).map(r => ROLE_LABEL[r] ?? r).join(', ') || '—',
            ],
          ]}
        />
        <div className="mt-4">
          <Input
            label="Motif de l'impersonation"
            placeholder="Raison de cette session d'impersonation"
            value={impMotif}
            onChange={e => setImpMotif(e.target.value)}
          />
        </div>
        {impError ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger mt-3 rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {impError}
          </p>
        ) : null}
        <div className="mt-4 flex items-center gap-3">
          <Button variant="primary" isLoading={impBusy} onClick={() => void confirmImpersonate()}>
            Confirmer
          </Button>
          <Button variant="secondary" onClick={() => setToImpersonate(null)}>
            Annuler
          </Button>
        </div>
      </Modal>
    </div>
  );
}
