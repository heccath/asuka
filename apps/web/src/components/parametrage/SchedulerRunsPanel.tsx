// Exécutions planifiées (D3/D7) : écran manquant signalé par plan-finalisation.md
// — l'API existait (GET /api/v1/scheduler/runs) sans aucun client web. Lecture
// seule : on ne relance rien depuis l'écran, on vérifie que le planificateur
// tourne (scan des impayés, intérêts d'épargne, provisions mensuelles…).
'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  fetchSchedulerRuns,
  formatSchedule,
  type ApiSchedulerJob,
  type ApiSchedulerRun,
} from '../../lib/scheduler';
import { Badge, Card, DataTable, type Column } from '../ui';

const STATUS_TONE: Record<string, 'success' | 'danger' | 'warning' | 'neutral'> = {
  succes: 'success',
  echec: 'danger',
  en_cours: 'warning',
};

function fmt(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' });
}

export function SchedulerRunsPanel({ isDemo }: { isDemo: boolean }) {
  const [runs, setRuns] = useState<ApiSchedulerRun[]>([]);
  const [jobs, setJobs] = useState<ApiSchedulerJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;
    fetchSchedulerRuns()
      .then(r => {
        if (cancelled) return;
        setRuns(r.runs);
        setJobs(r.jobs);
        setLoaded(true);
      })
      .catch(err => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : 'Exécutions indisponibles.');
        setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const columns: Column<ApiSchedulerRun>[] = [
    {
      key: 'jobName',
      header: 'Tâche',
      render: r => <span className="font-medium">{r.jobName}</span>,
    },
    { key: 'startedAt', header: 'Démarrée', render: r => fmt(r.startedAt) },
    { key: 'finishedAt', header: 'Terminée', render: r => fmt(r.finishedAt) },
    {
      key: 'status',
      header: 'Statut',
      render: r => <Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.status}</Badge>,
    },
  ];

  return (
    <Card
      title="Tâches planifiées"
      subtitle={
        isDemo
          ? 'Indisponible en mode démo — nécessite une session réelle.'
          : 'Scan des impayés, intérêts d’épargne, provisions mensuelles, réactivation des moratoires'
      }
    >
      {isDemo ? (
        <p className="text-muted text-sm">Disponible avec une session réelle.</p>
      ) : error ? (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      ) : (
        <>
          {jobs.length > 0 ? (
            <p className="text-muted mb-3 text-xs">
              {jobs.map(j => `${j.name} (${formatSchedule(j.schedule)})`).join(' · ')}
            </p>
          ) : null}
          <DataTable
            columns={columns}
            data={runs}
            rowKey={r => r.id}
            loading={!loaded}
            emptyMessage="Aucune exécution enregistrée."
          />
        </>
      )}
    </Card>
  );
}
