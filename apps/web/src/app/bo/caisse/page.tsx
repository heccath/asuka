// Caisse (SC-BO-17 → 20 — Sprint 5-6) : journaux d'encaissement/décaissement,
// fonds de caisse et indicateurs (US-O-01 → 07). Branché sur /api/v1/cash/* en
// mode réel : liste des caisses, ouverture de journée (caisse.ouvrir), journal
// d'une caisse (caisse.lire), opération (caisse.encaisser). Le comptage et la
// clôture de journée restent en démo.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ClosurePanel } from '../../../components/caisse/ClosurePanel';
import { PendingOperations } from '../../../components/caisse/PendingOperations';
import { TransfersPanel } from '../../../components/caisse/TransfersPanel';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  SearchableSelect,
  StatCard,
  Tabs,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  fetchCashOperations,
  fetchCashRegisters,
  openCashRegisterApi,
  recordCashOperationApi,
  type ApiCashOperation,
  type ApiCashRegister,
} from '../../../lib/cash';

interface CashOpRow {
  id: string;
  receiptNo: string;
  type: 'encaissement' | 'decaissement';
  category: string;
  montant: number;
  statut: 'validee' | 'en_attente';
}

interface RegisterRow {
  id: string;
  name: string;
  statut: 'ouverte' | 'fermee';
}

const DEMO_REGISTERS: RegisterRow[] = [
  { id: 'cr-demo-1', name: 'Caisse principale — Siège', statut: 'ouverte' },
  { id: 'cr-demo-2', name: 'Caisse principale — Médina', statut: 'ouverte' },
];

const DEMO_OPS: CashOpRow[] = [
  {
    id: 'OP-1',
    receiptNo: '000124',
    type: 'encaissement',
    category: 'echeance',
    montant: 120_000,
    statut: 'validee',
  },
  {
    id: 'OP-2',
    receiptNo: '000125',
    type: 'encaissement',
    category: 'epargne',
    montant: 25_000,
    statut: 'validee',
  },
  {
    id: 'OP-3',
    receiptNo: '—',
    type: 'decaissement',
    category: 'credit',
    montant: 600_000,
    statut: 'en_attente',
  },
];

const CATEGORY_LABEL: Record<string, string> = {
  echeance: 'Échéance',
  epargne: 'Épargne',
  tontine: 'Tontine',
  caution: 'Caution',
  frais: 'Frais',
  credit: 'Décaissement crédit',
  autre: 'Autre',
};

const COUNT_DEMO = [
  { denomination: '10 000', quantity: 120, montant: '1 200 000' },
  { denomination: '5 000', quantity: 90, montant: '450 000' },
  { denomination: '1 000', quantity: 200, montant: '200 000' },
  { denomination: '500', quantity: 150, montant: '75 000' },
];

export default function CaissePage() {
  const { isDemo, permissions } = useSession();
  const canOuvrir = permissions.some(p => p.module === 'caisse' && p.action === 'ouvrir');
  const canEncaisser = permissions.some(p => p.module === 'caisse' && p.action === 'encaisser');
  const canCloturer = permissions.some(p => p.module === 'caisse' && p.action === 'cloturer');
  const canTransferer = permissions.some(p => p.module === 'caisse' && p.action === 'transferer');

  const [registers, setRegisters] = useState<RegisterRow[]>(isDemo ? DEMO_REGISTERS : []);
  const [registerId, setRegisterId] = useState(isDemo ? DEMO_REGISTERS[0].id : '');
  const [ops, setOps] = useState<CashOpRow[]>(isDemo ? DEMO_OPS : []);
  const [rawOps, setRawOps] = useState<ApiCashOperation[]>([]);
  const [rawRegisters, setRawRegisters] = useState<ApiCashRegister[]>([]);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Clôture de journée (ouverte depuis l'en-tête).
  const [closureOpen, setClosureOpen] = useState(false);

  // Ouverture de journée.
  const [openOpen, setOpenOpen] = useState(false);
  const [openFund, setOpenFund] = useState('');
  const [openError, setOpenError] = useState<string | null>(null);

  // Nouvelle opération.
  const [operationOpen, setOperationOpen] = useState(false);
  const [opType, setOpType] = useState('encaissement');
  const [opCategory, setOpCategory] = useState('echeance');
  const [opMontant, setOpMontant] = useState('');
  const [opError, setOpError] = useState<string | null>(null);
  const [opDone, setOpDone] = useState<string | null>(null);

  // Confirmation visible au niveau de la page (la modale se referme).
  const [pageNote, setPageNote] = useState<string | null>(null);

  const loadRegister = async (id: string): Promise<void> => {
    const rows: ApiCashOperation[] = await fetchCashOperations(id);
    setRawOps(rows);
    setOps(
      rows.map(o => ({
        id: o.id,
        receiptNo: o.receiptNo ?? '—',
        type: o.type === 'decaissement' ? 'decaissement' : 'encaissement',
        category: o.category,
        montant: Number(o.amount),
        statut: o.status === 'validee' ? 'validee' : 'en_attente',
      }))
    );
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const list: ApiCashRegister[] = await fetchCashRegisters();
        const rows: RegisterRow[] = list.map(r => ({
          id: r.id,
          name: r.name,
          statut: r.status === 'ouverte' ? 'ouverte' : 'fermee',
        }));
        setRegisters(rows);
        setRawRegisters(list);
        setError(null);
        if (rows.length > 0) {
          setRegisterId(rows[0].id);
          await loadRegister(rows[0].id);
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les caisses.');
      } finally {
        // Phase 9 (fin-F1/G3) : posé même en cas d'échec — sinon l'écran
        // reste indéfiniment en état "chargement".
        setLiveLoaded(true);
      }
    })();
  }, [isDemo]);

  const refreshRegisters = async () => {
    try {
      const list = await fetchCashRegisters();
      setRawRegisters(list);
      setRegisters(
        list.map(r => ({
          id: r.id,
          name: r.name,
          statut: r.status === 'ouverte' ? 'ouverte' : 'fermee',
        }))
      );
    } catch {
      // l'état affiché reste celui du dernier chargement
    }
  };

  const selectRegister = async (id: string) => {
    setRegisterId(id);
    if (isDemo) return;
    try {
      await loadRegister(id);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Journal indisponible.');
    }
  };

  const runOpen = async () => {
    if (!registerId) return;
    if (isDemo) {
      setRegisters(prev =>
        prev.map(r => (r.id === registerId ? { ...r, statut: 'ouverte' as const } : r))
      );
      setPageNote('Journée ouverte (démo).');
      setOpenOpen(false);
      return;
    }
    setBusy(true);
    setOpenError(null);
    try {
      await openCashRegisterApi(registerId, Number(openFund) || 0);
      setRegisters(prev =>
        prev.map(r => (r.id === registerId ? { ...r, statut: 'ouverte' as const } : r))
      );
      setPageNote('Journée ouverte — la caisse accepte les opérations.');
      setOpenOpen(false);
    } catch (err) {
      setOpenError(err instanceof ApiError ? err.message : 'Ouverture impossible.');
    } finally {
      setBusy(false);
    }
  };

  const runOperation = async () => {
    if (!registerId) return;
    if (isDemo) {
      setOps(prev => [
        {
          id: `OP-${prev.length + 1}`,
          receiptNo: '—',
          type: opType as 'encaissement',
          category: opCategory,
          montant: Number(opMontant),
          statut: 'validee',
        },
        ...prev,
      ]);
      setOpDone(`Opération enregistrée (démo) — reçu numéroté généré.`);
      setOperationOpen(false);
      return;
    }
    if (!opMontant || Number(opMontant) <= 0) {
      setOpError('Montant invalide.');
      return;
    }
    setBusy(true);
    setOpError(null);
    try {
      const created = await recordCashOperationApi({
        registerId,
        type: opType as 'encaissement',
        category: opCategory,
        amount: Number(opMontant),
      });
      await loadRegister(registerId);
      setPageNote(
        created.requiresSecondValidation
          ? 'Opération au-delà du plafond : en attente de validation par une 2ᵉ personne (onglet Validations).'
          : 'Opération enregistrée — reçu numéroté généré.'
      );
      setOperationOpen(false);
      setOpMontant('');
    } catch (err) {
      setOpError(err instanceof ApiError ? err.message : 'Opération refusée.');
    } finally {
      setBusy(false);
    }
  };

  const today = ops.filter(o => o.statut === 'validee');
  const encaisse = today.filter(o => o.type === 'encaissement').reduce((s, o) => s + o.montant, 0);
  const decaisse = today.filter(o => o.type === 'decaissement').reduce((s, o) => s + o.montant, 0);
  // Solde théorique du jour, pas le total encaissé (DEC-A15) : sinon la carte
  // affiche le même chiffre que « Encaissé (jour) » et ignore les décaissements.
  const solde = encaisse - decaisse;
  const currentRegister = registers.find(r => r.id === registerId);

  const columns: Column<CashOpRow>[] = [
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
    {
      key: 'category',
      header: 'Catégorie',
      render: row => CATEGORY_LABEL[row.category] ?? row.category,
    },
    {
      key: 'montant',
      header: 'Montant',
      align: 'right',
      render: row => row.montant.toLocaleString('fr-FR') + ' FCFA',
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row =>
        row.statut === 'en_attente' ? (
          <Badge tone="warning">Double validation requise</Badge>
        ) : (
          <Badge tone="success">Validée</Badge>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Caisse"
        title="Caisse"
        description="Journal de caisse — opérations du jour, fonds, comptage et clôture (US-O-01 → 11)."
        actions={
          <>
            {(isDemo || canOuvrir) && (
              <Button variant="secondary" size="sm" onClick={() => setOpenOpen(true)}>
                Ouvrir la journée
              </Button>
            )}
            {(isDemo || canEncaisser) && (
              <Button size="sm" onClick={() => setOperationOpen(true)}>
                Nouvelle opération
              </Button>
            )}
            {!isDemo && canCloturer && currentRegister?.statut === 'ouverte' && (
              <Button variant="secondary" size="sm" onClick={() => setClosureOpen(true)}>
                Clôturer la caisse
              </Button>
            )}
          </>
        }
      />

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      {pageNote ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          {pageNote}
        </p>
      ) : null}

      <div className="flex flex-wrap items-end gap-4">
        <SearchableSelect
          label="Caisse"
          value={registerId}
          onChange={e => void selectRegister(e.target.value)}
          options={registers.map(r => ({
            label: `${r.name} · ${r.statut === 'ouverte' ? 'Ouverte' : 'Fermée'}`,
            value: r.id,
          }))}
          className="w-80"
        />
        {currentRegister?.statut === 'fermee' && !isDemo ? (
          <p className="text-sm text-amber-600">
            Caisse fermée — ouvrez la journée avant d&apos;enregistrer une opération.
          </p>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Fonds de caisse"
          value={solde.toLocaleString('fr-FR') + ' FCFA'}
          hint="solde du jour"
          tone="brand"
        />
        <StatCard
          label="Encaissé (jour)"
          value={encaisse.toLocaleString('fr-FR') + ' FCFA'}
          tone="success"
        />
        <StatCard
          label="Décaissé (jour)"
          value={decaisse.toLocaleString('fr-FR') + ' FCFA'}
          tone="warning"
        />
        <StatCard
          label="Plafond caisse"
          value={
            currentRegister
              ? `${currentRegister.name} · ${currentRegister.statut === 'ouverte' ? 'Ouverte' : 'Fermée'}`
              : '—'
          }
          hint="voir configuration agence"
          tone="neutral"
        />
      </div>

      {isDemo ? (
        <>
          <Card
            title="Opérations du jour"
            subtitle={liveLoaded ? 'Données API' : isDemo ? 'Démonstration' : 'aucune donnée'}
          >
            <DataTable
              columns={columns}
              data={ops}
              rowKey={r => r.id}
              emptyMessage="Aucune opération aujourd’hui."
            />
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Clôture de journée (US-O-08) — démo">
              <DataTable columns={countColumns} data={COUNT_DEMO} rowKey={r => r.denomination} />
              <div className="bg-elevated mt-4 flex items-center justify-between rounded-2xl px-4 py-3">
                <div>
                  <p className="text-muted text-sm">Solde théorique</p>
                  <p className="text-ink text-lg font-semibold">1 925 000 FCFA</p>
                </div>
                <div className="text-right">
                  <p className="text-muted text-sm">Écart</p>
                  <p className="text-lg font-semibold text-emerald-600">0 FCFA</p>
                </div>
              </div>
            </Card>
            <Card title="Récapitulatif du jour — démo">
              <div className="space-y-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">Fonds de départ</span>
                  <span className="text-ink font-medium">1 500 000 FCFA</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Total encaissé</span>
                  <span className="text-ink font-medium">845 000 FCFA</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Total décaissé</span>
                  <span className="text-ink font-medium">− 620 000 FCFA</span>
                </div>
                <div className="border-hairline flex justify-between border-t pt-3">
                  <span className="text-ink font-medium">Solde théorique</span>
                  <span className="text-ink font-semibold">1 925 000 FCFA</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">À déposer en banque (excédent)</span>
                  <span className="font-medium text-amber-600">0 FCFA</span>
                </div>
              </div>
            </Card>
          </div>
        </>
      ) : (
        <Tabs
          ariaLabel="Caisse"
          tabs={[
            {
              id: 'journal',
              label: 'Journal',
              content: (
                <Card
                  title="Opérations de la caisse"
                  subtitle={liveLoaded ? 'Données API' : 'aucune donnée'}
                >
                  <DataTable
                    columns={columns}
                    data={ops}
                    loading={!liveLoaded}
                    rowKey={r => r.id}
                    emptyMessage="Aucune opération."
                  />
                </Card>
              ),
            },
            {
              id: 'validations',
              label: 'Validations',
              badge:
                rawOps.filter(o => o.status === 'en_attente_double_validation').length || undefined,
              content: (
                <PendingOperations
                  operations={rawOps}
                  canValidate={canEncaisser}
                  onChanged={() => void selectRegister(registerId)}
                />
              ),
            },
            {
              id: 'cloture',
              label: 'Clôture',
              content: (
                <ClosurePanel
                  registerId={registerId}
                  registerOpen={currentRegister?.statut === 'ouverte'}
                  canClose={canCloturer}
                  onChanged={() => void refreshRegisters()}
                />
              ),
            },
            {
              id: 'transferts',
              label: 'Transferts',
              content: (
                <TransfersPanel
                  registers={rawRegisters}
                  canTransfer={canTransferer}
                  onChanged={() => void selectRegister(registerId)}
                />
              ),
            },
          ]}
        />
      )}

      {/* Clôture de journée : même panneau que l'onglet « Clôture », à portée de l'en-tête */}
      <Modal
        open={closureOpen}
        onClose={() => setClosureOpen(false)}
        title="Clôturer la caisse"
        description={currentRegister?.name}
        size="lg"
      >
        {currentRegister ? (
          <ClosurePanel
            registerId={registerId}
            registerOpen={currentRegister.statut === 'ouverte'}
            canClose={canCloturer}
            onChanged={() => void refreshRegisters()}
          />
        ) : null}
      </Modal>

      {/* Ouverture de journée */}
      <Modal
        open={openOpen}
        onClose={() => setOpenOpen(false)}
        title="Ouvrir la journée de caisse"
        description="Le fonds de caisse initial est tracé comme opération (retrait banque)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={busy} disabled={busy} onClick={() => void runOpen()}>
              Ouvrir
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {openError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {openError}
            </p>
          ) : null}
          <Input
            label="Fonds de départ (FCFA)"
            type="number"
            min={0}
            value={openFund}
            onChange={e => setOpenFund(e.target.value)}
            placeholder="0"
          />
        </div>
      </Modal>

      {/* Nouvelle opération de caisse */}
      <Modal
        open={operationOpen}
        onClose={() => setOperationOpen(false)}
        title="Nouvelle opération de caisse"
        description="Au-delà du plafond d'opération : double validation + OTP par un second utilisateur."
        footer={
          <>
            <Button variant="secondary" onClick={() => setOperationOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={busy} disabled={busy} onClick={() => void runOperation()}>
              Enregistrer l&apos;opération
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {opError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {opError}
            </p>
          ) : null}
          {opDone ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              {opDone}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SearchableSelect
              label="Type"
              value={opType}
              onChange={e => setOpType(e.target.value)}
              options={[
                { value: 'encaissement', label: 'Encaissement' },
                { value: 'decaissement', label: 'Décaissement' },
                { value: 'depot_banque', label: 'Dépôt en banque' },
                { value: 'retrait_banque', label: 'Retrait en banque' },
              ]}
            />
            <SearchableSelect
              label="Catégorie"
              value={opCategory}
              onChange={e => setOpCategory(e.target.value)}
              options={[
                { value: 'echeance', label: 'Échéance' },
                { value: 'epargne', label: 'Épargne' },
                { value: 'tontine', label: 'Tontine' },
                { value: 'credit', label: 'Décaissement crédit' },
                { value: 'autre', label: 'Autre' },
              ]}
            />
          </div>
          <Input
            label="Montant (FCFA)"
            type="number"
            min={0}
            value={opMontant}
            onChange={e => setOpMontant(e.target.value)}
            placeholder="0"
          />
        </div>
      </Modal>
    </div>
  );
}

const countColumns: Column<(typeof COUNT_DEMO)[number]>[] = [
  { key: 'denomination', header: 'Coupure', render: row => row.denomination + ' FCFA' },
  { key: 'quantity', header: 'Quantité', render: row => row.quantity },
  { key: 'montant', header: 'Montant', render: row => row.montant + ' FCFA' },
];
