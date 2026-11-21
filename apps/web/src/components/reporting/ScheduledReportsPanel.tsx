'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  createReportDefinitionApi,
  deleteReportDefinitionApi,
  downloadRunCsv,
  exportDefinitionCsv,
  fetchReportDefinitions,
  fetchReportRuns,
  runReportApi,
  type ApiReportDefinition,
  type ApiReportRun,
  type ReportPeriodicity,
  type ReportType,
} from '../../lib/reporting';
import { Badge, Button, Card, DataTable, Input, Modal, Select, type Column } from '../ui';

const TYPE_LABELS: Record<ReportType, string> = {
  kpi: 'Indicateurs clés',
  consolide: 'Consolidé siège',
  reglementaire: 'Réglementaire LCB-FT',
  social: 'Social',
};

const PERIODICITY_LABELS: Record<ReportPeriodicity, string> = {
  quotidien: 'Quotidien',
  hebdomadaire: 'Hebdomadaire',
  mensuel: 'Mensuel',
  a_la_demande: 'À la demande',
};

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

function message(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

export interface ScheduledReportsPanelProps {
  canConfigure: boolean;
  canExport: boolean;
}

/** Rapports programmés : définitions, exécution à la demande, archive des exécutions. */
export function ScheduledReportsPanel({ canConfigure, canExport }: ScheduledReportsPanelProps) {
  const [definitions, setDefinitions] = useState<ApiReportDefinition[]>([]);
  const [runs, setRuns] = useState<ApiReportRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<ApiReportDefinition | null>(null);

  const [name, setName] = useState('');
  const [type, setType] = useState<ReportType>('kpi');
  const [periodicity, setPeriodicity] = useState<ReportPeriodicity>('mensuel');
  const [recipients, setRecipients] = useState('');

  const load = useCallback(async () => {
    try {
      const [defs, runList] = await Promise.all([fetchReportDefinitions(), fetchReportRuns()]);
      setDefinitions(defs);
      setRuns(runList);
      setError(null);
    } catch (err) {
      setError(message(err, 'Impossible de charger les rapports programmés.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Différé : le chargement initial ne met pas à jour l'état pendant l'effet.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function act(key: string, fn: () => Promise<void>, done?: string): Promise<void> {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      await load();
    } catch (err) {
      setError(message(err, 'Action impossible.'));
    } finally {
      setBusy(null);
    }
  }

  async function submitCreate(): Promise<void> {
    await act(
      'create',
      async () => {
        await createReportDefinitionApi({
          name: name.trim(),
          type,
          periodicity,
          recipients: recipients
            .split(/[,;\s]+/)
            .map(r => r.trim())
            .filter(Boolean),
        });
        setCreating(false);
        setName('');
        setRecipients('');
      },
      'Rapport programmé créé.'
    );
  }

  const defName = (id: string): string =>
    definitions.find(d => d.id === id)?.name ?? 'Rapport supprimé';

  const defColumns: Column<ApiReportDefinition>[] = [
    { key: 'name', header: 'Nom', render: d => <span className="font-medium">{d.name}</span> },
    { key: 'type', header: 'Type', render: d => TYPE_LABELS[d.type] ?? d.type },
    {
      key: 'periodicity',
      header: 'Périodicité',
      render: d => PERIODICITY_LABELS[d.periodicity] ?? d.periodicity,
    },
    { key: 'next', header: 'Prochaine exécution', render: d => fmtDate(d.nextRunAt) },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: d => (
        <div className="flex flex-wrap justify-end gap-2">
          {canExport ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                isLoading={busy === `run-${d.id}`}
                onClick={() =>
                  void act(
                    `run-${d.id}`,
                    async () => {
                      await runReportApi(d.id);
                    },
                    `« ${d.name} » exécuté et archivé.`
                  )
                }
              >
                Exécuter
              </Button>
              <Button
                size="sm"
                variant="outline"
                isLoading={busy === `csv-${d.id}`}
                onClick={() => void act(`csv-${d.id}`, () => exportDefinitionCsv(d.id))}
              >
                Exporter CSV
              </Button>
            </>
          ) : null}
          {canConfigure ? (
            <Button size="sm" variant="danger-soft" onClick={() => setToDelete(d)}>
              Supprimer
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const runColumns: Column<ApiReportRun>[] = [
    { key: 'runAt', header: 'Exécuté le', render: r => fmtDate(r.runAt) },
    { key: 'def', header: 'Rapport', render: r => defName(r.definitionId) },
    { key: 'file', header: 'Fichier', render: r => r.fileRef ?? '—' },
    {
      key: 'dl',
      header: '',
      align: 'right',
      render: r =>
        canExport ? (
          <Button
            size="sm"
            variant="ghost"
            isLoading={busy === `dl-${r.id}`}
            onClick={() => void act(`dl-${r.id}`, () => downloadRunCsv(r.id))}
          >
            Télécharger
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}

      <Card
        title="Rapports programmés"
        subtitle="Définitions exécutées à la demande ou à échéance"
        actions={
          canConfigure ? (
            <Button size="sm" onClick={() => setCreating(true)}>
              Nouveau rapport
            </Button>
          ) : null
        }
      >
        <DataTable
          columns={defColumns}
          data={definitions}
          rowKey={d => d.id}
          loading={loading}
          emptyMessage="Aucun rapport programmé."
        />
      </Card>

      <Card title="Exécutions archivées" subtitle="Chaque exécution conserve ses données">
        <DataTable
          columns={runColumns}
          data={runs}
          rowKey={r => r.id}
          loading={loading}
          emptyMessage="Aucune exécution pour le moment."
        />
      </Card>

      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Nouveau rapport programmé"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreating(false)}>
              Annuler
            </Button>
            <Button
              disabled={name.trim().length === 0}
              isLoading={busy === 'create'}
              onClick={() => void submitCreate()}
            >
              Créer
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Nom du rapport" value={name} onChange={e => setName(e.target.value)} />
          <Select
            label="Type de rapport"
            value={type}
            onChange={e => setType(e.target.value as ReportType)}
            options={Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label }))}
          />
          <Select
            label="Périodicité"
            value={periodicity}
            onChange={e => setPeriodicity(e.target.value as ReportPeriodicity)}
            options={Object.entries(PERIODICITY_LABELS).map(([value, label]) => ({ value, label }))}
          />
          <Input
            label="Destinataires (e-mails, facultatif)"
            hint="Séparés par des virgules. L’envoi automatique par e-mail n’est pas encore actif."
            value={recipients}
            onChange={e => setRecipients(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title="Supprimer ce rapport ?"
        description={
          toDelete
            ? `« ${toDelete.name} » et ses exécutions archivées seront supprimés.`
            : undefined
        }
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setToDelete(null)}>
              Conserver
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const target = toDelete;
                setToDelete(null);
                if (target) {
                  void act(
                    `del-${target.id}`,
                    () => deleteReportDefinitionApi(target.id),
                    'Rapport supprimé.'
                  );
                }
              }}
            >
              Supprimer
            </Button>
          </>
        }
      >
        <Badge tone="warning">Action définitive</Badge>
      </Modal>
    </div>
  );
}
