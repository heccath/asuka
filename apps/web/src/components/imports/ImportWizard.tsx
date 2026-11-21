'use client';

import { useState, type ChangeEvent } from 'react';

import { ApiError } from '../../lib/api';
import {
  CLIENT_CSV_COLUMNS,
  CLIENT_CSV_TEMPLATE,
  importClientsApi,
  previewClientsImportApi,
  type ApiImportPreview,
  type ApiImportResult,
} from '../../lib/imports';
import { Badge, Button, Card, DataTable, StatStrip, type Column } from '../ui';

type PreviewError = ApiImportPreview['errors'][number];

const errorColumns: Column<PreviewError>[] = [
  { key: 'row', header: 'Ligne', render: e => e.row },
  { key: 'column', header: 'Colonne', render: e => e.column ?? '—' },
  { key: 'message', header: 'Problème', render: e => e.message },
];

export interface ImportWizardProps {
  structureId: string | null;
  onImported: () => void;
}

/** Assistant d'import de clients : fichier → contrôle qualité → import partiel. */
export function ImportWizard({ structureId, onImported }: ImportWizardProps) {
  const [filename, setFilename] = useState('import-clients.csv');
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState<ApiImportPreview | null>(null);
  const [result, setResult] = useState<ApiImportResult | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);

  function reset(): void {
    setPreview(null);
    setResult(null);
    setError(null);
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    if (!file) return;
    reset();
    setFilename(file.name);
    setContent(await file.text());
  }

  async function runPreview(): Promise<void> {
    setBusy('preview');
    setError(null);
    setResult(null);
    try {
      setPreview(await previewClientsImportApi(content));
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : 'Contrôle du fichier impossible.');
    } finally {
      setBusy(null);
    }
  }

  async function runImport(): Promise<void> {
    if (!structureId) return;
    setBusy('import');
    setError(null);
    try {
      setResult(await importClientsApi({ filename, content, structureId }));
      setPreview(null);
      onImported();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Import impossible.');
    } finally {
      setBusy(null);
    }
  }

  function downloadTemplate(): void {
    const url = URL.createObjectURL(new Blob([CLIENT_CSV_TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modele-clients.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const blocked =
    preview !== null && (preview.missingColumns.length > 0 || preview.validRows === 0);

  return (
    <div className="space-y-4">
      <Card
        title="1. Fichier à importer"
        subtitle="CSV avec en-têtes, séparateur « ; » ou « , »"
        actions={
          <Button size="sm" variant="outline" onClick={downloadTemplate}>
            Télécharger le modèle
          </Button>
        }
      >
        <ul className="text-muted mb-4 grid gap-1 text-sm sm:grid-cols-2">
          {CLIENT_CSV_COLUMNS.map(c => (
            <li key={c.name}>
              <code className="text-ink">{c.name}</code>
              {c.required ? ' (obligatoire)' : ''} — {c.hint}
            </li>
          ))}
        </ul>
        <div className="space-y-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="import-file" className="text-ink text-sm font-medium">
              Choisir un fichier CSV
            </label>
            <input
              id="import-file"
              type="file"
              accept=".csv,text/csv"
              onChange={e => void onFile(e)}
              className="text-sm"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="import-content" className="text-ink text-sm font-medium">
              ou coller le contenu
            </label>
            <textarea
              id="import-content"
              rows={5}
              value={content}
              onChange={e => {
                reset();
                setContent(e.target.value);
              }}
              className="border-hairline bg-surface text-ink w-full rounded-lg border p-2 font-mono text-xs"
            />
          </div>
          <Button
            disabled={content.trim().length === 0}
            isLoading={busy === 'preview'}
            onClick={() => void runPreview()}
          >
            Contrôler le fichier
          </Button>
        </div>
      </Card>

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      {preview ? (
        <Card
          title="2. Contrôle qualité"
          subtitle={`${filename} — aucune donnée écrite à ce stade`}
        >
          <StatStrip
            ariaLabel="Résultat du contrôle"
            items={[
              { label: 'Lignes lues', value: String(preview.totalRows) },
              { label: 'Lignes valides', value: String(preview.validRows) },
              {
                label: 'Lignes en erreur',
                value: String(preview.errorRows),
                tone: preview.errorRows > 0 ? 'alert' : 'default',
              },
            ]}
          />
          {preview.missingColumns.length > 0 ? (
            <p role="alert" className="text-danger mt-3 text-sm">
              Colonnes obligatoires absentes : {preview.missingColumns.join(', ')}.
            </p>
          ) : null}
          {preview.errors.length > 0 ? (
            <div className="mt-4">
              <h4 className="text-ink mb-2 text-sm font-semibold">Erreurs ligne à ligne</h4>
              <DataTable
                columns={errorColumns}
                data={preview.errors}
                rowKey={e => `${e.row}-${e.column ?? ''}-${e.message}`}
              />
              {preview.errorsTruncated ? (
                <p className="text-muted mt-2 text-xs">
                  Seules les 200 premières erreurs sont affichées.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              disabled={blocked || !structureId}
              isLoading={busy === 'import'}
              onClick={() => void runImport()}
            >
              {`Importer les ${preview.validRows} lignes valides`}
            </Button>
            {preview.errorRows > 0 && !blocked ? (
              <span className="text-muted text-sm">
                Import partiel : les {preview.errorRows} lignes en erreur seront ignorées et listées
                dans l’historique.
              </span>
            ) : null}
            {!structureId ? (
              <span className="text-danger text-sm">Aucune agence rattachée à votre compte.</span>
            ) : null}
          </div>
        </Card>
      ) : null}

      {result ? (
        <Card title="3. Résultat">
          <div role="status" className="space-y-2 text-sm">
            <Badge
              tone={
                result.status === 'termine'
                  ? 'success'
                  : result.status === 'partiel'
                    ? 'warning'
                    : 'danger'
              }
            >
              {result.status === 'termine'
                ? 'Terminé'
                : result.status === 'partiel'
                  ? 'Partiel'
                  : 'Échec'}
            </Badge>
            <p>
              {result.importedRows} clients importés sur {result.totalRows} lignes
              {result.errorRows > 0 ? `, ${result.errorRows} lignes en erreur` : ''}.
            </p>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
