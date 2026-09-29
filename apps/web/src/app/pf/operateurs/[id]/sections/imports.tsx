'use client';

// Section Imports : migration initiale des clients (US-P-10).
import { useState } from 'react';

import { useSession } from '../../../../../components/auth/AuthGate';
import { Badge, Button, Card, DataTable, Input, Select } from '../../../../../components/ui';
import { DEMO_IMPORTS, IMPORT_COLUMNS } from '../../shared';

export function ImportsSection() {
  const { isDemo } = useSession();
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <p className="text-muted text-sm">
          Migration initiale des clients (US-P-10) : contrôle qualité ligne à ligne — aucune ligne
          invalide n&apos;est importée, un rapport d&apos;erreurs est fourni pour correction.
        </p>
        {isDemo ? (
          <Button variant="secondary" onClick={() => setOpen(v => !v)}>
            {open ? 'Fermer' : '+ Importer un CSV'}
          </Button>
        ) : null}
      </div>
      {isDemo && open ? (
        <Card title="Importer un fichier CSV">
          <div className="grid gap-4 md:grid-cols-2">
            <Input
              label="Fichier"
              placeholder="clients-migration.csv"
              value=""
              onChange={() => undefined}
            />
            <Select
              label="Type"
              value="clients"
              onChange={() => undefined}
              options={[{ value: 'clients', label: 'Clients' }]}
            />
          </div>
          <p className="text-muted mt-3 text-xs">
            Colonnes attendues : first_name, last_name, phone (obligatoires), email, type. Les
            clients importés arrivent en statut « prospect » — KYC à valider.
          </p>
        </Card>
      ) : null}
      {isDemo ? (
        <>
          <Card>
            <DataTable columns={IMPORT_COLUMNS} data={DEMO_IMPORTS} rowKey={r => r.id} />
          </Card>
          <Card title="Rapport d'erreurs — J1 (extrait)">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-hairline text-muted border-b text-xs tracking-wide uppercase">
                  <th className="py-2 pr-3 font-medium">Ligne</th>
                  <th className="py-2 pr-3 font-medium">Colonne</th>
                  <th className="py-2 font-medium">Erreur</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['14', 'phone', 'Téléphone invalide : « 77123 ».'],
                  ['27', 'first_name', 'Colonne requise manquante.'],
                  ['31', 'phone', 'Téléphone invalide : « +221 77 abc ».'],
                  ['52', 'last_name', 'Colonne requise manquante.'],
                ].map(([line, column, message]) => (
                  <tr key={`${line}-${column}`} className="border-b border-slate-50">
                    <td className="text-muted py-2 pr-3">{line}</td>
                    <td className="py-2 pr-3">
                      <Badge tone="neutral">{column}</Badge>
                    </td>
                    <td className="text-ink py-2">{message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      ) : (
        <Card>
          <p className="text-muted px-2.5 py-3 text-sm">
            Les imports de migration se lancent dans le back-office de chaque opérateur (avec son
            propre plan comptable et ses structures) : la console plateforme n&apos;expose pas les
            historiques d&apos;import individuels.
          </p>
        </Card>
      )}
    </div>
  );
}
