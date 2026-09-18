'use client';

// Section Structure : siège (provisionné à la création) + agences / points de
// service. Les agences sont créées AVANT les utilisateurs : elles servent de
// rattachement aux comptes de l'opérateur (US-P-04/05).
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Button, Card, Input, Select } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import { createTenantStructureApi, fetchTenantDetail } from '../../../../../lib/platform-operators';
import type { TenantRow } from '../../shared';

interface StructureSectionProps {
  tenant: TenantRow | null;
}

interface StructureRow {
  id: string;
  type: string;
  name: string;
  zone: string | null;
}

const TYPE_LABEL: Record<string, string> = {
  siege: 'Siège',
  agence: 'Agence',
  point_de_service: 'Point de service',
};

export function StructureSection({ tenant }: StructureSectionProps) {
  const { isDemo } = useSession();
  const [rows, setRows] = useState<StructureRow[]>(
    isDemo
      ? [
          { id: 'S1', type: 'siege', name: 'Siège social', zone: null },
          { id: 'S2', type: 'agence', name: 'Agence Pikine', zone: 'Dakar' },
          { id: 'S3', type: 'agence', name: 'Agence Rufisque', zone: 'Dakar' },
        ]
      : []
  );
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState('agence');
  const [zone, setZone] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!tenant || isDemo) return;
    const t = tenant;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const detail = await fetchTenantDetail(t.id);
        if (cancelled) return;
        setRows(
          (Array.isArray(detail.structures) ? detail.structures : []).map((s): StructureRow => {
            const raw = s as { id?: unknown; type?: unknown; name?: unknown; zone?: unknown };
            return {
              id: String(raw.id ?? ''),
              type: String(raw.type ?? ''),
              name: String(raw.name ?? ''),
              zone: typeof raw.zone === 'string' ? raw.zone : null,
            };
          })
        );
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement des structures impossible.');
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
      const detail = await fetchTenantDetail(tenant.id);
      setRows(
        (Array.isArray(detail.structures) ? detail.structures : []).map((s): StructureRow => {
          const raw = s as { id?: unknown; type?: unknown; name?: unknown; zone?: unknown };
          return {
            id: String(raw.id ?? ''),
            type: String(raw.type ?? ''),
            name: String(raw.name ?? ''),
            zone: typeof raw.zone === 'string' ? raw.zone : null,
          };
        })
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Chargement des structures impossible.');
    }
  };

  const create = async () => {
    setBusy(true);
    setSent(false);
    setError(null);
    try {
      if (!isDemo) {
        await createTenantStructureApi(tenant.id, {
          name: name.trim(),
          type,
          zone: zone.trim() || undefined,
        });
        await refresh();
      } else {
        setRows(prev => [
          ...prev,
          { id: `S${Date.now()}`, type, name: name.trim(), zone: zone.trim() || null },
        ]);
      }
      setName('');
      setZone('');
      setFormOpen(false);
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Création de la structure impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="Structure organisationnelle" subtitle="siège et agences de l'opérateur">
        <div className="flex items-start justify-between gap-4">
          <p className="text-sm text-slate-500">
            Créez d&apos;abord les agences : elles serviront de rattachement aux utilisateurs de
            l&apos;opérateur (le directeur est rattaché au siège).
          </p>
          <Button variant="secondary" onClick={() => setFormOpen(v => !v)}>
            {formOpen ? 'Fermer' : '+ Créer une agence'}
          </Button>
        </div>

        {formOpen ? (
          <div className="mt-4 grid gap-4 rounded-2xl border border-slate-200 p-4 md:grid-cols-3">
            <Input
              label="Nom"
              placeholder="Agence Pikine"
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <Select
              label="Type"
              value={type}
              onChange={e => setType(e.target.value)}
              options={[
                { value: 'agence', label: 'Agence' },
                { value: 'point_de_service', label: 'Point de service' },
              ]}
            />
            <Input
              label="Zone / ville"
              placeholder="Dakar"
              value={zone}
              onChange={e => setZone(e.target.value)}
            />
            <div className="md:col-span-3">
              <Button
                variant="primary"
                isLoading={busy}
                disabled={busy || !name.trim()}
                onClick={() => void create()}
              >
                Créer la structure
              </Button>
              {sent ? (
                <span className="ml-3 text-sm text-emerald-600">✓ Structure créée</span>
              ) : null}
            </div>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="border-danger/20 bg-danger-bg text-danger mt-4 rounded-xl border px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : null}
      </Card>

      <Card title="Structures">
        {rows.length === 0 ? (
          <p className="px-2.5 py-3 text-sm text-slate-500">
            {isDemo ? 'Aucune structure — créez vos agences.' : 'Chargement…'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map(s => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800">{s.name}</p>
                  <p className="text-xs text-slate-400">{s.zone ?? '—'}</p>
                </div>
                <Badge
                  tone={s.type === 'siege' ? 'brand' : s.type === 'agence' ? 'neutral' : 'warning'}
                >
                  {TYPE_LABEL[s.type] ?? s.type}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-400">
          La structure siège est provisionnée à la création de l&apos;opérateur — les utilisateurs
          (hors directeur) sont rattachés à une agence.
        </p>
      </Card>
    </div>
  );
}
