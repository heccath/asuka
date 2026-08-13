// File KYC (SC-BO-05 — Sprint 3–4) : file des prospects à valider, avec
// statut, agence et actions. Données de démonstration en socle — le branchement
// sur GET /api/v1/kyc/prospects se fait avec l'auth réelle (SP2-T3).
'use client';

import { useState } from 'react';

import { Badge, Card, DataTable, type Column } from '../../../components/ui';
import { ViewAction } from '../../../components/ui/DetailGrid';
import { DossierModal } from '../../../components/ui/DossierModal';
import { DEMO_PROSPECTS, PROSPECT_STATUS_LABEL, type DemoProspect } from '../../../lib/demo-data';

export default function ProspectsPage() {
const [selected, setSelected] = useState<DemoProspect | null>(null);

const columns: Column<DemoProspect>[] = [
    {
      key: 'nom',
      header: 'Prospect',
      render: row => <span className="font-medium text-slate-800">{row.nom}</span>,
    },
    {
      key: 'telephone',
      header: 'Téléphone',
      render: row => <span className="tabular-nums">{row.telephone}</span>,
    },
    { key: 'agence', header: 'Agence', render: row => <span>{row.agence}</span> },
    {
      key: 'documents',
      header: 'Pièces',
      render: row => <span className="tabular-nums">{row.documents}</span>,
    },
    {
      key: 'statut',
      header: 'Statut',
      render: row => {
      const meta = PROSPECT_STATUS_LABEL[row.statut] ?? row.statut;
      const tone = row.statut === 'a_valider' ? 'warning' : row.statut === 'pieces_demandees' ? 'info' : row.statut === 'valide' ? 'success' : 'danger';
      return <Badge tone={tone}>{meta}</Badge>;
      },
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
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">File KYC</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Dossiers d&apos;inscription à valider (US-C-05 → 07) — données de démonstration.
        </p>
      </section>

      <Card title="Prospects en attente" subtitle="4 dossiers · filtrables par statut">
        <DataTable columns={columns} data={DEMO_PROSPECTS} rowKey={r => r.id} />
      </Card>

      {/* Dossier complet dans la modale — identité, pièces, décision */}
      <DossierModal key={selected?.id ?? 'none'} dossier={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
