'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  fetchBackupStatus,
  fetchRestoreExercises,
  type ApiBackupEntry,
  type ApiBackupStatus,
  type ApiRestoreExercise,
} from '../../lib/backups';
import { Badge, Card, DataTable, StatStrip, type Column } from '../ui';

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

function fmtSize(bytes: number): string {
  if (bytes >= 1e9)
    return `${(bytes / 1e9).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go`;
  if (bytes >= 1e6)
    return `${(bytes / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo`;
  return `${Math.round(bytes / 1e3).toLocaleString('fr-FR')} Ko`;
}

/** Minutes → « 2 h 05 » ou « 12 min ». */
export function fmtMinutes(min: number | null): string {
  if (min === null) return '—';
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `${h} h ${String(m).padStart(2, '0')}`;
}

const EXERCISE_STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  reussi: { label: 'Réussi', tone: 'success' },
  partiel: { label: 'Partiel', tone: 'warning' },
  echec: { label: 'Échec', tone: 'danger' },
};

const KINDS: Record<string, string> = {
  mensuel: 'Mensuel',
  pra: 'Exercice PRA',
  ponctuel: 'Ponctuel',
};

const backupColumns: Column<ApiBackupEntry>[] = [
  { key: 'at', header: 'Date', render: b => fmtDate(b.at) },
  { key: 'name', header: 'Sauvegarde', render: b => b.name },
  { key: 'monthly', header: 'Type', render: b => (b.monthly ? 'Mensuelle' : 'Quotidienne') },
  { key: 'size', header: 'Taille', align: 'right', render: b => fmtSize(b.sizeBytes) },
];

const exerciseColumns: Column<ApiRestoreExercise>[] = [
  { key: 'startedAt', header: 'Date', render: e => fmtDate(e.startedAt) },
  { key: 'kind', header: 'Exercice', render: e => KINDS[e.kind] ?? e.kind },
  {
    key: 'status',
    header: 'Résultat',
    render: e => {
      const m = EXERCISE_STATUS[e.status];
      return <Badge tone={m.tone}>{m.label}</Badge>;
    },
  },
  {
    key: 'duration',
    header: 'Durée (RTO observé)',
    align: 'right',
    render: e => fmtMinutes(e.durationMinutes),
  },
  {
    key: 'checks',
    header: 'Contrôles',
    align: 'right',
    render: e => (e.checksTotal ? `${e.checksPassed ?? 0} / ${e.checksTotal}` : '—'),
  },
  { key: 'notes', header: 'Remarques', render: e => e.notes ?? '—' },
];

/** Vue d'ensemble : dernière sauvegarde, RPO/RTO observés, alertes, exercices. */
export function BackupsOverview() {
  const [status, setStatus] = useState<ApiBackupStatus | null>(null);
  const [exercises, setExercises] = useState<ApiRestoreExercise[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, e] = await Promise.all([fetchBackupStatus(), fetchRestoreExercises()]);
      setStatus(s);
      setExercises(e);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Supervision indisponible.');
    }
  }, []);

  useEffect(() => {
    // Différé : le chargement initial ne met pas à jour l'état pendant l'effet.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  if (error) {
    return (
      <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
        {error}
      </p>
    );
  }
  if (!status) return <p className="text-muted text-sm">Chargement…</p>;

  return (
    <div className="space-y-4">
      {status.alerts.length > 0 ? (
        <div role="alert" className="bg-warning-bg text-warning rounded-xl px-4 py-3 text-sm">
          <p className="font-semibold">À surveiller</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {status.alerts.map(a => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          Sauvegardes et reprise conformes aux objectifs.
        </p>
      )}

      <StatStrip
        ariaLabel="Sauvegardes et reprise"
        items={[
          {
            label: 'Dernière sauvegarde',
            value: status.lastBackup ? fmtDate(status.lastBackup.at) : 'Aucune',
            hint: status.lastBackup ? fmtSize(status.lastBackup.sizeBytes) : undefined,
            tone: status.lastBackup ? 'default' : 'alert',
          },
          {
            label: 'RPO observé',
            value: fmtMinutes(status.rpo.observedMinutes),
            hint: `Cible ${fmtMinutes(status.rpo.targetMinutes)}`,
            tone: status.rpo.ok === false ? 'alert' : 'default',
          },
          {
            label: 'RTO observé',
            value: fmtMinutes(status.rto.lastObservedMinutes),
            hint: `Cible ${fmtMinutes(status.rto.targetMinutes)}`,
            tone: status.rto.ok === false ? 'alert' : 'default',
          },
          {
            label: 'Archivage WAL',
            value: status.wal ? `${status.wal.count} segments` : 'Absent',
            hint: status.wal?.lastAt ? `Dernier : ${fmtDate(status.wal.lastAt)}` : undefined,
            tone: status.wal ? 'default' : 'alert',
          },
        ]}
      />

      <Card title="Exercices de restauration" subtitle="Historique et durées réelles">
        <DataTable
          columns={exerciseColumns}
          data={exercises}
          rowKey={e => e.id}
          emptyMessage="Aucun exercice enregistré."
        />
      </Card>

      <Card title="Sauvegardes de base" subtitle="30 plus récentes">
        <DataTable
          columns={backupColumns}
          data={status.backups}
          rowKey={b => b.name}
          emptyMessage="Aucune sauvegarde trouvée."
        />
      </Card>
    </div>
  );
}
