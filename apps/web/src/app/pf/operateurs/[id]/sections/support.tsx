'use client';

// Section Support : sessions d'assistance de cet opérateur (US-P-26).
import { useEffect, useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Button, Card, DataTable, Input, Select } from '../../../../../components/ui';
import { ApiError } from '../../../../../lib/api';
import { fetchSupportSessions, openSupportSessionApi } from '../../../../../lib/supervision';
import { SUPPORT_COLUMNS, type SupportSessionRow, type TenantRow } from '../../shared';

interface SupportSectionProps {
  tenant: TenantRow | null;
}

const DEMO_SESSIONS: SupportSessionRow[] = [
  {
    id: 'P1',
    tenant: 'KAFO',
    agent: 'support@asuka.app',
    motif: 'Assistance configuration caisse (ticket #42)',
    fin: 'dans 22 min',
    status: 'active',
  },
];

export function SupportSection({ tenant }: SupportSectionProps) {
  const { isDemo } = useSession();
  const [sessions, setSessions] = useState<SupportSessionRow[]>(isDemo ? DEMO_SESSIONS : []);
  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState('60');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    if (!tenant) return;
    const t = tenant;
    let cancelled = false;
    async function load(): Promise<void> {
      try {
        const rows = await fetchSupportSessions();
        if (cancelled) return;
        setSessions(
          rows
            .filter(s => s.tenant_code === t.code)
            .map((s): SupportSessionRow => ({
              id: s.id,
              tenant: s.tenant_code,
              agent: s.opened_by_email,
              motif: s.reason,
              fin:
                s.status_effectif === 'active'
                  ? `expire ${new Date(s.expires_at).toLocaleDateString('fr-FR')}`
                  : 'clôturée',
              status: s.status_effectif === 'active' ? 'active' : 'cloturee',
            }))
        );
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Chargement des sessions impossible.');
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [tenant, isDemo]);

  if (!tenant) return null;

  const openSession = async () => {
    setBusy(true);
    setError(null);
    try {
      await openSupportSessionApi({
        tenantId: tenant.id,
        reason: reason.trim(),
        durationMinutes: Number(duration),
      });
      setReason('');
      setOpen(false);
      setSessions(
        await fetchSupportSessions().then(rows =>
          rows
            .filter(s => s.tenant_code === tenant.code)
            .map((s): SupportSessionRow => ({
              id: s.id,
              tenant: s.tenant_code,
              agent: s.opened_by_email,
              motif: s.reason,
              fin:
                s.status_effectif === 'active'
                  ? `expire ${new Date(s.expires_at).toLocaleDateString('fr-FR')}`
                  : 'clôturée',
              status: s.status_effectif === 'active' ? 'active' : 'cloturee',
            }))
        )
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ouverture de la session impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-slate-400">
          Assistance tracée (US-P-26) : chaque session est temporaire, limitée et journalisée dans
          l&apos;audit — jamais d&apos;accès silencieux.
        </p>
        <Button variant="secondary" onClick={() => setOpen(v => !v)}>
          {open ? 'Fermer' : '+ Ouvrir une session'}
        </Button>
      </div>
      {open ? (
        <Card title="Nouvelle session d'assistance">
          <div className="grid gap-4 md:grid-cols-2">
            <Select
              label="Durée"
              value={duration}
              onChange={e => setDuration(e.target.value)}
              options={[
                { value: '30', label: '30 minutes' },
                { value: '60', label: '1 heure' },
                { value: '240', label: '4 heures (max)' },
              ]}
            />
            <Input
              label="Motif / n° de ticket"
              placeholder="Assistance configuration caisse (ticket #42)"
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
          </div>
          {error ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger mt-4 rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {error}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            {isDemo ? (
              <Button size="sm" onClick={() => setOpen(false)}>
                Ouvrir (démo)
              </Button>
            ) : (
              <Button
                size="sm"
                isLoading={busy}
                disabled={busy || !reason.trim()}
                onClick={() => void openSession()}
              >
                Ouvrir la session
              </Button>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-400">
            L&apos;ouverture et la clôture sont tracées dans l&apos;audit (action
            support.session_opened / session_closed).
          </p>
        </Card>
      ) : null}
      <Card>
        <DataTable
          columns={SUPPORT_COLUMNS}
          data={sessions}
          rowKey={r => r.id}
          emptyMessage="Aucune session d'assistance pour cet opérateur."
        />
      </Card>
    </div>
  );
}
