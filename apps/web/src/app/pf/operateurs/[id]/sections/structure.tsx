'use client';

// Section Structure : structures organisationnelles (siège, agences).
import { useEffect, useState } from 'react';

import { Badge, Card } from '../../../../../components/ui';
import { useSession } from '../../../../../components/auth/AuthGate';
import { ApiError } from '../../../../../lib/api';
import { fetchTenantDetail } from '../../../../../lib/platform-operators';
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

  useEffect(() => {
    if (!tenant) return;
    const t = tenant;
    if (isDemo) return;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const detail = await fetchTenantDetail(t.id);
        if (cancelled) return;
        setRows(
          (Array.isArray(detail.structures) ? detail.structures : []).map(
            (s): StructureRow => {
              const raw = s as { id?: unknown; type?: unknown; name?: unknown; zone?: unknown };
              return {
                id: String(raw.id ?? ''),
                type: String(raw.type ?? ''),
                name: String(raw.name ?? ''),
                zone: typeof raw.zone === 'string' ? raw.zone : null,
              };
            }
          )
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

  return (
    <Card title="Structure organisationnelle" subtitle="siège et agences de l'opérateur">
      {error ? (
        <p role="alert" className="mb-4 rounded-xl border border-danger/20 bg-danger-bg px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <p className="px-2.5 py-3 text-sm text-slate-500">
          {isDemo ? 'Aucune structure — la structure siège est provisionnée à la création.' : 'Chargement…'}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map(s => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">{s.name}</p>
                <p className="text-xs text-slate-400">{s.zone ?? '—'}</p>
              </div>
              <Badge tone={s.type === 'siege' ? 'brand' : 'neutral'}>{s.type}</Badge>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
