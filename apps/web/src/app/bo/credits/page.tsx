// Contrats de crédit (SC-BO-10/13 — Sprint 5–6) : contrats actifs avec montant,
// taux, prochaine échéance et statut. Données de démonstration en socle.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { DetailGrid, ViewAction } from '../../../components/ui/DetailGrid';

interface Credit {
  id: string;
  contractNo: string;
  client: string;
  montant: number;
  taux: string;
  prochaineEcheance: string;
  statut: string;
}

const DEMO_CREDITS: Credit[] = [
  {
    id: 'C-1',
    contractNo: 'CT-2026-001',
    client: 'Fatou Ndiaye',
    montant: 800_000,
    taux: '24 %',
    prochaineEcheance: '1 200 000 FCFA — 15 sept. 2026',
    statut: 'actif',
  },
  {
    id: 'C-2',
    contractNo: 'CT-2026-002',
    client: 'Ibrahima Fall',
    montant: 2_500_000,
    taux: '20 %',
    prochaineEcheance: '1 450 000 FCFA — 20 sept. 2026',
    statut: 'actif',
  },
  {
    id: 'C-3',
    contractNo: 'CT-2025-118',
    client: 'Aminata Sow',
    montant: 450_000,
    taux: '24 %',
    prochaineEcheance: '— (solde)',
    statut: 'solde',
  },
];

export default function CreditsPage() {
  const [selected, setSelected] = useState<Credit | null>(null);

  const columns: Column<Credit>[] = [
    { key: 'contractNo', header: 'Contrat', render: row => row.contractNo },
    { key: 'client', header: 'Client', render: row => row.client },
    {
      key: 'montant',
      header: 'Montant',
      render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
    },
    { key: 'taux', header: 'Taux', render: row => row.taux },
    { key: 'prochaineEcheance', header: 'Prochaine échéance', render: row => row.prochaineEcheance },
    {
      key: 'statut',
      header: 'Statut',
      render: row => (
        <Badge tone={row.statut === 'actif' ? 'success' : 'neutral'}>
          {row.statut === 'actif' ? 'Actif' : 'Soldé'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => <ViewAction label={`Voir le contrat ${row.contractNo}`} onClick={() => setSelected(row)} />,
    },
  ];

  const encours = DEMO_CREDITS.filter(c => c.statut === 'actif').length;
  const volume = DEMO_CREDITS.filter(c => c.statut === 'actif').reduce((s, c) => s + c.montant, 0);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Crédits</h1>
        <p className="mt-1 text-sm text-slate-500">
          Contrats actifs, échéanciers et décaissements (US-C-23 → 28).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Contrats actifs" value={String(encours)} />
        <StatCard
          label="Encours total"
          value={volume.toLocaleString('fr-FR') + ' FCFA'}
        />
        <StatCard label="Taux moyen" value="22,7 %" />
        <StatCard label="PAR 30" value="3,2 %" />
      </div>

      <Card title="Contrats de crédit">
        <DataTable columns={columns} data={DEMO_CREDITS} rowKey={r => r.id} />
      </Card>

      {/* Détail du contrat */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Contrat ${selected.contractNo}` : 'Contrat'}
        description={selected ? `${selected.client} · ${selected.statut === 'actif' ? 'en cours' : 'soldé'}` : undefined}
        footer={
          selected ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Fermer
              </Button>
              <Button disabled={selected.statut !== 'actif'}>Voir l&apos;échéancier</Button>
            </>
          ) : null
        }
      >
        {selected ? (
          <DetailGrid
            items={[
              ['Contrat', selected.contractNo],
              ['Client', selected.client],
              ['Montant', selected.montant.toLocaleString('fr-FR') + ' FCFA'],
              ['Taux', selected.taux],
              ['Prochaine échéance', selected.prochaineEcheance],
              ['Statut', selected.statut === 'actif' ? 'Actif' : 'Soldé'],
              ['Échéances restantes', selected.statut === 'actif' ? '4' : '0'],
              ['Retards', 'Aucun'],
            ]}
          />
        ) : null}
      </Modal>
    </div>
  );
}
