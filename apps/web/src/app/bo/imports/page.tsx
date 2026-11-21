// Imports de migration initiale (D8, US-P-10) : assistant de contrôle et
// d'import de clients, historique et erreurs ligne à ligne. 100 % API.
'use client';

import { useCallback, useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ImportHistory } from '../../../components/imports/ImportHistory';
import { ImportWizard } from '../../../components/imports/ImportWizard';
import { PageHeader, Tabs } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { fetchImports, type ApiImportJob } from '../../../lib/imports';

export default function ImportsPage() {
  const { isDemo, permissions, structure } = useSession();
  const canCreate = permissions.some(p => p.module === 'clients' && p.action === 'creer');
  const [jobs, setJobs] = useState<ApiImportJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setJobs(await fetchImports());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Historique des imports indisponible.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isDemo) return;
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [isDemo, load]);

  if (isDemo) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Imports"
          description="Migration initiale des clients depuis un fichier CSV."
        />
        <p className="text-muted text-sm">
          L’assistant d’import n’est pas disponible en mode démonstration.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Imports"
        description="Migration initiale des clients depuis un fichier CSV : contrôle qualité avant import, erreurs ligne à ligne."
      />
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      <Tabs
        ariaLabel="Imports"
        tabs={[
          ...(canCreate
            ? [
                {
                  id: 'assistant',
                  label: 'Nouvel import',
                  content: (
                    <ImportWizard
                      structureId={structure?.id ?? null}
                      onImported={() => void load()}
                    />
                  ),
                },
              ]
            : []),
          {
            id: 'historique',
            label: 'Historique',
            badge: jobs.length > 0 ? String(jobs.length) : undefined,
            content: <ImportHistory jobs={jobs} loading={loading} />,
          },
        ]}
      />
    </div>
  );
}
