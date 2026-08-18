// Journal d'audit plateforme (super admin) — vue trans-tenant du journal
// d'audit (migration 0020, GET /api/v1/platform/audit). Mode démo : lignes
// fictives. Chaque ligne est immuable (aucun UPDATE/DELETE sur audit_log).
'use client';

import { useEffect, useState } from 'react';

import { Badge, Card, DataTable, Select, StatCard, type Column } from '../../../components/ui';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchPlatformAudit, type PlatformAuditEntry } from '../../../lib/platform-audit';

interface AuditRow {
  id: string;
  action: string;
  entite: string;
  acteur: string;
  operateur: string;
  terminal: string;
  horodatage: string;
}

const DEMO_AUDIT: AuditRow[] = [
  { id: '1', action: 'platform.tenant_created', entite: 'tenant', acteur: 'recit-pf@test.test', operateur: 'RECIT2', terminal: '—', horodatage: '14/08/2026 12:42' },
  { id: '2', action: 'platform.user_disabled', entite: 'user', acteur: 'recit-pf@test.test', operateur: 'PILOT1', terminal: '—', horodatage: '14/08/2026 11:05' },
  { id: '3', action: 'products.updated', entite: 'products', acteur: 'dg@soleil.imf', operateur: 'PILOT1', terminal: '—', horodatage: '14/08/2026 10:18' },
  { id: '4', action: 'portal.user_created', entite: 'users', acteur: 'dg@soleil.imf', operateur: 'PILOT1', terminal: '—', horodatage: '14/08/2026 09:52' },
  { id: '5', action: 'platform.support_session_opened', entite: 'support_session', acteur: 'support@asuka.sn', operateur: 'DEMO', terminal: '—', horodatage: '13/08/2026 17:30' },
];

function fromApi(entry: PlatformAuditEntry): AuditRow {
  return {
    id: entry.id,
    action: entry.action,
    entite: entry.entityType,
    acteur: entry.actorEmail ?? '—',
    operateur: entry.tenantCode ?? 'Plateforme',
    terminal: entry.terminal ?? '—',
    horodatage: new Date(entry.createdAt).toLocaleString('fr-FR'),
  };
}

export default function PfAuditPage() {
  const { isDemo } = useSession();
  const [rows, setRows] = useState<AuditRow[]>(isDemo ? DEMO_AUDIT : []);
  const [live, setLive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tenantFilter, setTenantFilter] = useState('tous');

  const load = async (tenantCode?: string) => {
    try {
      setRows((await fetchPlatformAudit(tenantCode, 100)).map(fromApi));
      setLive(true);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de charger le journal.');
    }
  };

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      await load();
    })();
  }, [isDemo]);

  const tenantOptions = Array.from(new Set(rows.map(r => r.operateur)));

  const columns: Column<AuditRow>[] = [
    { key: 'horodatage', header: 'Horodatage', render: row => <span className="tabular text-xs">{row.horodatage}</span> },
    { key: 'action', header: 'Action', sortable: true, render: row => <span className="font-medium">{row.action}</span> },
    { key: 'entite', header: 'Entité', render: row => row.entite },
    { key: 'acteur', header: 'Acteur', render: row => row.acteur },
    {
      key: 'operateur',
      header: 'Opérateur',
      align: 'center',
      render: row => (
        <Badge tone={row.operateur === 'Plateforme' ? 'brand' : 'neutral'}>{row.operateur}</Badge>
      ),
    },
    { key: 'terminal', header: 'Terminal', render: row => row.terminal },
  ];

  const filtered = tenantFilter === 'tous' ? rows : rows.filter(r => r.operateur === tenantFilter);

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Console plateforme
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Journal d&apos;audit</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Traçabilité complète de la plateforme — chaque ligne est immuable (aucun UPDATE/DELETE
          sur audit_log). {live ? 'Synchronisé avec l’API.' : isDemo ? 'Mode démo : données fictives.' : 'Chargement…'}
        </p>
      </section>

      {error ? (
        <p role="alert" className="rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Événements (page)" value={String(filtered.length)} tone="brand" />
        <StatCard label="Actions de configuration" value={String(filtered.filter(r => r.action.includes('.') && !r.action.startsWith('platform.')).length)} tone="neutral" />
        <StatCard label="Actions plateforme" value={String(filtered.filter(r => r.action.startsWith('platform.')).length)} tone="success" />
        <StatCard label="Opérateurs concernés" value={String(tenantOptions.length)} tone="neutral" />
      </div>

      <Card
        title="Événements récents"
        subtitle="100 derniers événements — filtrables par opérateur"
        actions={
          <Select
            value={tenantFilter}
            onChange={e => {
              const v = e.target.value;
              setTenantFilter(v);
              if (!isDemo) void load(v === 'tous' ? undefined : v);
            }}
            options={[
              { value: 'tous', label: 'Tous les opérateurs' },
              ...tenantOptions.map(t => ({ value: t, label: t })),
            ]}
          />
        }
      >
        <DataTable columns={columns} data={filtered} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
