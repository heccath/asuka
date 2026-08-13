// Liste des clients (SC-BO-06 — Sprint 3–4) : clients KYC validés avec encours
// et statut, accès au dossier complet. Données de démonstration en socle.
'use client';

import { useState } from 'react';

import { Badge, Card, DataTable, StatCard, type Column } from '../../../components/ui';
import { ViewAction } from '../../../components/ui/DetailGrid';
import { DossierModal } from '../../../components/ui/DossierModal';
import {
  CLIENT_STATUS_LABEL,
  DEMO_CLIENTS,
  type DemoClient,
} from '../../../lib/demo-data';

const STATUS_TONE: Record<DemoClient['statut'], 'success' | 'danger' | 'neutral' | 'warning'> = {
  actif: 'success',
  en_retard: 'danger',
  solde: 'neutral',
  gele: 'warning',
};

export default function ClientsPage() {
  const [selected, setSelected] = useState<DemoClient | null>(null);

  const columns: Column<DemoClient>[] = [
    {
      key: 'nom',
      header: 'Client',
      sortable: true,
      render: row => (
        <a href={`/bo/clients/${row.id}`} className="font-medium text-primary-700 hover:underline">
          {row.nom}
        </a>
      ),
    },
    { key: 'telephone', header: 'Téléphone', render: row => row.telephone },
    { key: 'agence', header: 'Agence', sortable: true, render: row => row.agence },
    {
      key: 'encours',
      header: 'Encours',
      align: 'right',
      sortable: true,
      render: row => <span className="tabular font-medium">{row.encours.toLocaleString('fr-FR')} FCFA</span>,
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => <Badge tone={STATUS_TONE[row.statut]}>{CLIENT_STATUS_LABEL[row.statut]}</Badge>,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => <ViewAction label={`Voir le dossier de ${row.nom}`} onClick={() => setSelected(row)} />,
    },
  ];

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Clients</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Portefeuille clients KYC validés — encours, agence et statut (SC-BO-06).
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Clients actifs" value="1 248" delta={{ value: '+3,1 %', direction: 'up', positive: true }} hint="ce trimestre" tone="brand" />
        <StatCard label="Encours total" value="186,4 M FCFA" delta={{ value: '+5,2 %', direction: 'up', positive: true }} hint="vs mois dernier" tone="success" />
        <StatCard label="Clients en retard" value="23" delta={{ value: '−2', direction: 'down', positive: true }} hint="vs mois dernier" tone="danger" />
        <StatCard label="Comptes gelés (AML)" value="1" hint="contrôle en cours" tone="warning" />
      </div>

      <Card title="Portefeuille clients" subtitle="6 dossiers de démonstration — cliquer sur un nom ouvre le dossier">
        <DataTable columns={columns} data={DEMO_CLIENTS} rowKey={r => r.id} />
      </Card>

      {/* Dossier complet dans la modale — identité, pièces, décision */}
      <DossierModal key={selected?.id ?? 'none'} dossier={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
