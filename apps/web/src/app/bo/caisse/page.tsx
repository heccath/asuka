// Caisse (SC-BO-17 → 20 — Sprint 5–6) : journaux d'encaissement/décaissement,
// fonds de caisse et indicateurs (US-O-01 → 07). Données de démonstration.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Input, Modal, Select, StatCard, type Column } from '../../../components/ui';

interface CashOp {
  id: string;
  receiptNo: string;
  type: string;
  category: string;
  client: string;
  montant: number;
  statut: string;
}

const DEMO_OPS: CashOp[] = [
  {
    id: 'OP-1',
    receiptNo: '000124',
    type: 'encaissement',
    category: 'Échéance',
    client: 'Fatou Ndiaye',
    montant: 120_000,
    statut: 'validee',
  },
  {
    id: 'OP-2',
    receiptNo: '000125',
    type: 'encaissement',
    category: 'Épargne',
    client: 'Aminata Sow',
    montant: 25_000,
    statut: 'validee',
  },
  {
    id: 'OP-3',
    receiptNo: '—',
    type: 'décaissement',
    category: 'Crédit',
    client: 'Ibrahima Fall',
    montant: 600_000,
    statut: 'en_attente_double_validation',
  },
];

const columns: Column<CashOp>[] = [
  { key: 'receiptNo', header: 'Reçu', render: row => row.receiptNo },
  {
    key: 'type',
    header: 'Type',
    render: row => (
      <Badge tone={row.type === 'encaissement' ? 'success' : 'warning'}>
        {row.type === 'encaissement' ? 'Encaissement' : 'Décaissement'}
      </Badge>
    ),
  },
  { key: 'category', header: 'Catégorie', render: row => row.category },
  { key: 'client', header: 'Client', render: row => row.client },

  {
    key: 'montant',
    header: 'Montant',
    render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
  },
  {
    key: 'statut',
    header: 'Statut',
    render: row =>
      row.statut === 'en_attente_double_validation' ? (
        <Badge tone="warning">Double validation requise</Badge>
      ) : (
        <Badge tone="success">Validée</Badge>
      ),
  },
];

const DEMO_COUNTS = [
  { denomination: '10 000', quantity: 120, montant: '1 200 000' },
  { denomination: '5 000', quantity: 90, montant: '450 000' },
  { denomination: '1 000', quantity: 200, montant: '200 000' },
  { denomination: '500', quantity: 150, montant: '75 000' },
];

const countColumns: Column<(typeof DEMO_COUNTS)[number]>[] = [
  { key: 'denomination', header: 'Coupure', render: row => row.denomination + ' FCFA' },
  { key: 'quantity', header: 'Quantité', render: row => row.quantity },
  { key: 'montant', header: 'Montant', render: row => row.montant + ' FCFA' },
];

export default function CaissePage() {
  const [operationOpen, setOperationOpen] = useState(false);
  const [opType, setOpType] = useState('encaissement');
  const [opMontant, setOpMontant] = useState('');
  const [opSent, setOpSent] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Caisse
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Journal de caisse — opérations du jour, fonds, comptage et clôture (US-O-01 → 11).
          </p>
        </div>
        <Button onClick={() => setOperationOpen(true)}>Nouvelle opération</Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Fonds de caisse" value="2 450 000 FCFA" />
        <StatCard label="Encaissé (jour)" value="845 000 FCFA" />
        <StatCard label="Décaissé (jour)" value="620 000 FCFA" />
        <StatCard label="Plafond caisse" value="3 000 000 FCFA" />
      </div>

      <Card title="Opérations du jour — Caisse principale">
        <DataTable columns={columns} data={DEMO_OPS} rowKey={r => r.id} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Clôture de journée (US-O-08)">
          <DataTable columns={countColumns} data={DEMO_COUNTS} rowKey={r => r.denomination} />
          <div className="mt-4 flex items-center justify-between rounded-2xl bg-slate-50 px-4 py-3">
            <div>
              <p className="text-sm text-slate-500">Solde théorique</p>
              <p className="text-lg font-semibold text-slate-900">1 925 000 FCFA</p>
            </div>
            <div className="text-right">
              <p className="text-sm text-slate-500">Écart</p>
              <p className="text-lg font-semibold text-emerald-600">0 FCFA</p>
            </div>
          </div>
        </Card>
        <Card title="Récapitulatif du jour">
          <div className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-500">Fonds de départ</span>
              <span className="font-medium text-slate-800">1 500 000 FCFA</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total encaissé</span>
              <span className="font-medium text-slate-800">845 000 FCFA</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Total décaissé</span>
              <span className="font-medium text-slate-800">− 620 000 FCFA</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-3">
              <span className="font-medium text-slate-700">Solde théorique</span>
              <span className="font-semibold text-slate-900">1 925 000 FCFA</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">À déposer en banque (excédent)</span>
              <span className="font-medium text-amber-600">0 FCFA</span>
            </div>
          </div>
        </Card>
      </div>

      {/* Nouvelle opération de caisse */}
      <Modal
        open={operationOpen}
        onClose={() => setOperationOpen(false)}
        title="Nouvelle opération de caisse"
        description="Encaissement ou décaissement — plafond 250 000 FCFA, au-delà : double validation + OTP."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOperationOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={!opMontant || Number(opMontant) <= 0}
              onClick={() => {
                setOpSent(true);
                setTimeout(() => setOperationOpen(false), 1200);
              }}
            >
              Enregistrer l&apos;opération
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Type"
              value={opType}
              onChange={e => setOpType(e.target.value)}
              options={[
                { value: 'encaissement', label: 'Encaissement' },
                { value: 'decaissement', label: 'Décaissement' },
              ]}
            />
            <Select
              label="Catégorie"
              defaultValue="echeance"
              options={[
                { value: 'echeance', label: 'Échéance' },
                { value: 'epargne', label: 'Épargne' },
                { value: 'credit', label: 'Décaissement crédit' },
                { value: 'autre', label: 'Autre' },
              ]}
            />
          </div>
          <Input
            label="Client"
            placeholder="Rechercher un client…"
            autoComplete="off"
          />
          <Input
            label="Montant"
            type="number"
            min={0}
            prefix="FCFA"
            value={opMontant}
            onChange={e => setOpMontant(e.target.value)}
            placeholder="0"
          />
          {opSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
                {opType === 'encaissement' ? 'Encaissement' : 'Décaissement'} enregistré — reçu numéroté généré.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
