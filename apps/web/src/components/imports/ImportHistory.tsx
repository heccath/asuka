'use client';

import { useState } from 'react';

import { ApiError } from '../../lib/api';
import { fetchImportDetail, type ApiImportError, type ApiImportJob } from '../../lib/imports';
import { Badge, Button, Card, DataTable, Modal, type Column } from '../ui';

const STATUS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  termine: { label: 'Terminé', tone: 'success' },
  partiel: { label: 'Partiel', tone: 'warning' },
  echec: { label: 'Échec', tone: 'danger' },
  en_cours: { label: 'En cours', tone: 'neutral' },
};

const errorColumns: Column<ApiImportError>[] = [
  { key: 'rowNumber', header: 'Ligne', render: e => e.rowNumber },
  { key: 'columnName', header: 'Colonne', render: e => e.columnName ?? '—' },
  { key: 'message', header: 'Problème', render: e => e.message },
];

export interface ImportHistoryProps {
  jobs: ApiImportJob[];
  loading: boolean;
}

/** Historique des imports avec le détail ligne à ligne des erreurs. */
export function ImportHistory({ jobs, loading }: ImportHistoryProps) {
  const [detail, setDetail] = useState<{ job: ApiImportJob; errors: ApiImportError[] } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  async function open(job: ApiImportJob): Promise<void> {
    setError(null);
    try {
      setDetail(await fetchImportDetail(job.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Détail indisponible.');
    }
  }

  const columns: Column<ApiImportJob>[] = [
    {
      key: 'createdAt',
      header: 'Date',
      render: j => new Date(j.createdAt).toLocaleString('fr-FR'),
    },
    {
      key: 'filename',
      header: 'Fichier',
      render: j => <span className="font-medium">{j.filename}</span>,
    },
    {
      key: 'status',
      header: 'Statut',
      render: j => {
        const meta = STATUS[j.status] ?? { label: j.status, tone: 'neutral' as const };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: 'importedRows',
      header: 'Importées',
      align: 'right',
      render: j => `${j.importedRows} / ${j.totalRows}`,
    },
    { key: 'errorRows', header: 'En erreur', align: 'right', render: j => j.errorRows },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: j => (
        <Button size="sm" variant="ghost" onClick={() => void open(j)}>
          Détail
        </Button>
      ),
    },
  ];

  return (
    <Card title="Historique des imports" subtitle="Traçabilité de la migration initiale">
      {error ? (
        <p role="alert" className="text-danger mb-3 text-sm">
          {error}
        </p>
      ) : null}
      <DataTable
        columns={columns}
        data={jobs}
        rowKey={j => j.id}
        loading={loading}
        emptyMessage="Aucun import pour le moment."
      />
      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail ? `Import « ${detail.job.filename} »` : ''}
        description={detail?.job.report?.summary}
        footer={<Button onClick={() => setDetail(null)}>Fermer</Button>}
      >
        {detail && detail.errors.length > 0 ? (
          <DataTable columns={errorColumns} data={detail.errors} rowKey={e => e.id} />
        ) : (
          <p className="text-muted text-sm">Aucune ligne en erreur.</p>
        )}
      </Modal>
    </Card>
  );
}
