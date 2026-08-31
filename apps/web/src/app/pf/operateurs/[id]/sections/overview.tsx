'use client';

// Aperçu de la fiche opérateur : état du processus de configuration complet
// (checklist vivante) + indicateurs clés.
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Card, DataTable, StatCard } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import {
  fetchTenantDetail,
  fetchTenantProducts,
  fetchTenantUsers,
} from '../../../../../lib/platform-operators';
import { PRODUCT_TYPE_LABEL, ROLE_LABEL, type TenantRow } from '../../shared';

interface OverviewProps {
  tenant: TenantRow | null;
}

export function OverviewSection({ tenant }: OverviewProps) {
  const { isDemo } = useSession();
  const [users, setUsers] = useState(isDemo ? 3 : 0);
  const [products, setProducts] = useState(isDemo ? 3 : 0);
  const [structures, setStructures] = useState(isDemo ? 1 : 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tenant) return;
    const t = tenant;
    if (isDemo) return;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const [usrs, prods, detail] = await Promise.all([
          fetchTenantUsers(t.id),
          fetchTenantProducts(t.id),
          fetchTenantDetail(t.id),
        ]);
        if (cancelled) return;
        setUsers(usrs.length);
        setProducts(prods.length);
        setStructures(Array.isArray(detail.structures) ? detail.structures.length : 0);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement du processus impossible.');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [tenant, isDemo]);

  if (!tenant) return null;

  const configOk = Boolean(tenant.name && tenant.country && tenant.currency);
  const steps = [
    {
      key: 'config',
      label: 'Configuration',
      detail: `${tenant.name} · ${tenant.country} · ${tenant.currency}`,
      done: configOk,
    },
    {
      key: 'structure',
      label: 'Structure organisationnelle',
      detail: `${structures} structure(s)`,
      done: structures > 0,
    },
    {
      key: 'roles',
      label: 'Rôles & profils',
      detail: '9 profils provisionnés à la création',
      done: true,
    },
    { key: 'utilisateurs', label: 'Utilisateurs', detail: `${users} compte(s)`, done: users > 0 },
    { key: 'produits', label: 'Produits', detail: `${products} au catalogue`, done: products > 0 },
  ] as const;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard label="Statut" value={tenant.status} />
        <StatCard label="Utilisateurs" value={String(users)} />
        <StatCard label="Produits" value={String(products)} />
      </div>

      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <Card
        title="Identité de l'opérateur"
        subtitle={`${tenant.code} · ${tenant.country} · ${tenant.currency}`}
      >
        <div className="grid gap-4 md:grid-cols-2">
          {[
            ['Nom légal', tenant.legalName ?? tenant.name ?? '—'],
            ['Sigle', tenant.sigle ?? '—'],
            ['Ville / Région', [tenant.city, tenant.region].filter(Boolean).join(' · ') || '—'],
            ['Adresse', tenant.headquartersAddress ?? '—'],
            ['Téléphone', tenant.contactPhone ?? '—'],
            ['Email', tenant.contactEmail ?? '—'],
            ['Site web', tenant.website ?? '—'],
            ['Directeur', tenant.directorName ?? '—'],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <p className="text-xs text-slate-400">{label}</p>
              <p className="text-sm font-medium text-slate-700">{value}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card
        title="Processus de configuration"
        subtitle={
          isDemo ? 'démonstration' : 'suivi en direct — chaque section est accessible ci-dessus'
        }
      >
        <ul className="divide-y divide-slate-100">
          {steps.map(step => (
            <li key={step.key} className="flex items-center gap-3 py-2.5">
              <span
                aria-hidden
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  step.done ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                }`}
              >
                {step.done ? '✓' : '•'}
              </span>
              <span className="flex-1 text-sm text-slate-700">{step.label}</span>
              <span className="text-xs text-slate-400">{step.detail}</span>
              <Badge tone={step.done ? 'success' : 'warning'}>
                {step.done ? 'fait' : 'en cours'}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Catalogue — extrait">
        <DataTable
          columns={[
            {
              key: 'code',
              header: 'Code',
              render: r => <span className="font-mono text-sm">{r.code}</span>,
            },
            {
              key: 'name',
              header: 'Produit',
              render: r => <span className="font-medium">{r.name}</span>,
            },
            { key: 'type', header: 'Type', render: r => PRODUCT_TYPE_LABEL[r.type] ?? r.type },
            {
              key: 'status',
              header: 'Statut',
              align: 'center',
              render: r => (
                <Badge tone={r.status === 'actif' ? 'success' : 'warning'}>{r.status}</Badge>
              ),
            },
          ]}
          data={isDemo ? DEMO_OVERVIEW_PRODUCTS : []}
          rowKey={r => r.id}
          emptyMessage="Aucun produit — la liste complète est dans la section Produits."
        />
      </Card>

      <Card title="Comptes — extrait">
        <DataTable
          columns={[
            {
              key: 'email',
              header: 'Email',
              render: r => <span className="font-medium">{r.email}</span>,
            },
            { key: 'structure', header: 'Structure', render: r => r.structure_name ?? '—' },
            {
              key: 'roles',
              header: 'Profils',
              render: r => r.roles.map(role => ROLE_LABEL[role] ?? role).join(', '),
            },
            {
              key: 'status',
              header: 'Statut',
              align: 'center',
              render: r => (
                <Badge tone={r.status === 'actif' ? 'success' : 'danger'}>{r.status}</Badge>
              ),
            },
          ]}
          data={isDemo ? DEMO_OVERVIEW_USERS : []}
          rowKey={r => r.id}
          emptyMessage="Aucun compte — la liste complète est dans la section Utilisateurs."
        />
      </Card>
    </div>
  );
}

const DEMO_OVERVIEW_USERS = [
  {
    id: 'U1',
    email: 'dg@soleil.imf',
    structure_name: 'Siège social',
    roles: ['dg'],
    status: 'actif',
  },
  {
    id: 'U2',
    email: 'comptable@soleil.imf',
    structure_name: 'Siège social',
    roles: ['comptable'],
    status: 'actif',
  },
  {
    id: 'U3',
    email: 'caissier@soleil.imf',
    structure_name: 'Agence Pikine',
    roles: ['caissier'],
    status: 'actif',
  },
];

const DEMO_OVERVIEW_PRODUCTS = [
  {
    id: 'P1',
    code: 'MCI',
    name: 'Micro-crédit individuel',
    type: 'credit_individuel',
    status: 'actif',
  },
  { id: 'P2', code: 'EPN', name: 'Épargne', type: 'epargne', status: 'actif' },
  { id: 'P3', code: 'TON', name: 'Tontine', type: 'tontine', status: 'actif' },
];
