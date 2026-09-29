// Portail self-service (US-P-12 → 14, 17, 18) : identité de l'opérateur, KPIs
// d'usage, feature flags (activation) et utilisateurs — branché sur
// /api/v1/portal (parametrage.lire / parametrage.configurer pour les flags).
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { Card, PageHeader, StatCard, Tabs } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  fetchPortalFlags,
  fetchPortalView,
  setFeatureFlagApi,
  type ApiPortalView,
} from '../../../lib/portal';

interface FlagRow {
  key: string;
  enabled: boolean;
}

const DEMO_VIEW: ApiPortalView = {
  tenant: {
    code: 'PILOT1',
    name: 'IMF Soleil Microfinance',
    country: 'SN',
    base_currency: 'XOF',
    status: 'actif',
  },
  kpis: { users: 12, structures: 5, products: 6, contracts_actifs: 342 },
  features: [],
};

const DEMO_FLAGS: FlagRow[] = [
  { key: 'tontine', enabled: true },
  { key: 'credit_groupe', enabled: true },
  { key: 'epargne', enabled: true },
  { key: 'mobile_money', enabled: false },
];

export default function PortailPage() {
  const { isDemo, permissions } = useSession();
  const canConfigure = permissions.some(
    p => p.module === 'parametrage' && p.action === 'configurer'
  );
  const [view, setView] = useState<ApiPortalView | null>(null);
  const [flags, setFlags] = useState<FlagRow[]>(isDemo ? DEMO_FLAGS : []);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const v = await fetchPortalView();
        const f = await fetchPortalFlags();
        setView(v);
        setFlags(f);
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Portail indisponible.');
      }
    })();
  }, [isDemo]);

  const toggleFlag = async (row: FlagRow) => {
    if (isDemo) {
      setFlags(prev => prev.map(f => (f.key === row.key ? { ...f, enabled: !f.enabled } : f)));
      return;
    }
    try {
      await setFeatureFlagApi(row.key, !row.enabled);
      setFlags(prev => prev.map(f => (f.key === row.key ? { ...f, enabled: !f.enabled } : f)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Mise à jour impossible.');
    }
  };

  const tenant = view?.tenant ?? (isDemo ? DEMO_VIEW.tenant : null);
  const kpis = view?.kpis ?? (isDemo ? DEMO_VIEW.kpis : null);
  const activedFlags = flags.filter(f => f.enabled).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Administration"
        title="Portail self-service"
        description="Identité de l'opérateur, KPIs d'usage et feature flags (US-P-12 → 14, 17, 18)."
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
          label="Opérateur"
          value={tenant?.code ?? '—'}
          hint={liveLoaded ? 'API' : isDemo ? 'démo' : 'indisponible'}
          tone="brand"
        />
        <StatCard
          label="Utilisateurs"
          value={kpis ? String(kpis.users ?? '—') : '—'}
          tone="success"
        />
        <StatCard
          label="Structures"
          value={kpis ? String(kpis.structures ?? '—') : '—'}
          tone="neutral"
        />
        <StatCard
          label="Contrats actifs"
          value={kpis ? String(kpis.contracts_actifs ?? '—') : '—'}
          tone="warning"
        />
      </div>

      <Tabs
        ariaLabel="Portail"
        tabs={[
          {
            id: 'identite',
            label: 'Identité',
            content: (
              <Card
                title="Identité de l’opérateur"
                subtitle={liveLoaded ? 'Données API' : 'Démonstration'}
              >
                <div className="grid gap-3 text-sm sm:grid-cols-2">
                  {[
                    ['Code', tenant?.code],
                    ['Nom', tenant?.name],
                    ['Pays', tenant?.country],
                    ['Devise', tenant?.base_currency],
                    ['Statut', tenant?.status],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-xl bg-slate-900 px-3 py-2">
                      <p className="text-xs text-slate-400">{k}</p>
                      <p className="font-medium text-slate-100">{v ?? '—'}</p>
                    </div>
                  ))}
                </div>
              </Card>
            ),
          },
          {
            id: 'flags',
            label: 'Feature flags',
            content: (
              <Card
                title="Fonctionnalités"
                subtitle={`${activedFlags}/${flags.length} activées — ${liveLoaded ? 'API' : 'démo'}`}
              >
                <ul className="divide-y divide-white/10">
                  {flags.map(f => (
                    <li key={f.key} className="flex items-center justify-between py-2.5">
                      <div className="flex items-center gap-3">
                        <span
                          className={`h-2.5 w-2.5 rounded-full ${f.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`}
                        />
                        <span className="font-mono text-sm text-slate-300">{f.key}</span>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-400">
                        <span className={f.enabled ? 'text-emerald-600' : 'text-slate-400'}>
                          {f.enabled ? 'Activée' : 'Désactivée'}
                        </span>
                        <input
                          type="checkbox"
                          checked={f.enabled}
                          disabled={!isDemo && !canConfigure}
                          onChange={() => void toggleFlag(f)}
                          className="accent-primary-600"
                        />
                      </label>
                    </li>
                  ))}
                </ul>
                {!isDemo && !canConfigure ? (
                  <p className="mt-3 text-xs text-slate-400">
                    La modification des flags requiert la permission parametrage.configurer.
                  </p>
                ) : null}
              </Card>
            ),
          },
        ]}
      />
    </div>
  );
}
