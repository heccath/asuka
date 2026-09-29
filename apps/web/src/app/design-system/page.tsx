'use client';

import { useState } from 'react';

import { ThemeToggle } from '../../components/layout/ThemeToggle';
import {
  Avatar,
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PhoneInput,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
  type Column,
} from '../../components/ui';

// ---------------------------------------------------------------------------
// Données de démonstration — portefeuille d'une IMF (tenant DEMO)
// ---------------------------------------------------------------------------
interface LoanRow {
  id: string;
  client: string;
  product: string;
  amount: number;
  outstanding: number;
  due: string;
  status: 'actif' | 'en_retard' | 'en_cours' | 'cloture';
  agent: string;
}

const loans: LoanRow[] = [
  {
    id: 'PR-2026-0142',
    client: 'Aïssatou Diallo',
    product: 'Crédit commerce',
    amount: 500_000,
    outstanding: 312_500,
    due: '12/08/2026',
    status: 'actif',
    agent: 'M. Ndiaye',
  },
  {
    id: 'PR-2026-0138',
    client: 'Oumar Sarr',
    product: 'Crédit groupe',
    amount: 1_200_000,
    outstanding: 450_000,
    due: '02/08/2026',
    status: 'en_retard',
    agent: 'M. Ndiaye',
  },
  {
    id: 'PR-2026-0131',
    client: 'Fatou Ba',
    product: 'Micro-entreprise',
    amount: 750_000,
    outstanding: 187_500,
    due: '21/08/2026',
    status: 'actif',
    agent: 'Mme Cissé',
  },
  {
    id: 'PR-2026-0127',
    client: 'Moussa Kane',
    product: 'Épargne garantie',
    amount: 300_000,
    outstanding: 0,
    due: '15/07/2026',
    status: 'cloture',
    agent: 'Mme Cissé',
  },
  {
    id: 'PR-2026-0124',
    client: 'Ndèye Fall',
    product: 'Crédit commerce',
    amount: 900_000,
    outstanding: 900_000,
    due: '30/08/2026',
    status: 'en_cours',
    agent: 'M. Ndiaye',
  },
];

const statusTone: Record<LoanRow['status'], 'success' | 'danger' | 'info' | 'neutral'> = {
  actif: 'success',
  en_retard: 'danger',
  en_cours: 'info',
  cloture: 'neutral',
};

const fmt = (n: number): string =>
  new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'XOF',
    maximumFractionDigits: 0,
  }).format(n);

const columns: Column<LoanRow>[] = [
  {
    key: 'client',
    header: 'Client',
    sortable: true,
    render: row => (
      <span className="flex items-center gap-2.5">
        <Avatar name={row.client} size="sm" />
        <span className="text-ink font-medium">{row.client}</span>
      </span>
    ),
  },
  { key: 'product', header: 'Produit', sortable: true, render: row => <span>{row.product}</span> },
  {
    key: 'amount',
    header: 'Montant',
    align: 'right',
    sortable: true,
    render: row => <span className="tabular">{fmt(row.amount)}</span>,
  },
  {
    key: 'outstanding',
    header: 'Restant dû',
    align: 'right',
    sortable: true,
    render: row => <span className="tabular font-medium">{fmt(row.outstanding)}</span>,
  },
  {
    key: 'due',
    header: 'Échéance',
    align: 'right',
    render: row => <span className="tabular">{row.due}</span>,
  },
  {
    key: 'status',
    header: 'Statut',
    align: 'center',
    render: row => (
      <StatusBadge tone={statusTone[row.status]} label={row.status.replace('_', ' ')} />
    ),
  },
  {
    key: 'agent',
    header: 'Chargé de crédit',
    sortable: true,
    render: row => <span>{row.agent}</span>,
  },
];

// ---------------------------------------------------------------------------
// Page — démonstration du design system
// ---------------------------------------------------------------------------
export default function DesignSystemPage() {
  const [modalOpen, setModalOpen] = useState(false);
  const [formSent, setFormSent] = useState(false);
  const [phone, setPhone] = useState('');
  const [product, setProduct] = useState('');

  return (
    <div className="min-h-screen">
      {/* Bandeau */}
      <header className="border-hairline bg-surface border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="bg-accent-solid grid size-9 place-items-center rounded-lg font-bold text-white">
              A
            </span>
            <div>
              <p className="text-ink text-sm leading-tight font-semibold">Asuka</p>
              <p className="text-muted text-xs leading-tight">IMF de démonstration · Dakar</p>
            </div>
          </div>
          <nav className="flex items-center gap-1 text-sm" aria-label="Navigation">
            <span className="bg-accent-soft text-accent-hover hidden rounded-md px-3 py-1.5 font-medium sm:inline">
              Tableau de bord
            </span>
            <span className="text-muted hidden px-3 py-1.5 md:inline">Clients</span>
            <span className="text-muted hidden px-3 py-1.5 md:inline">Crédits</span>
            <span className="text-muted hidden px-3 py-1.5 md:inline">Caisse</span>
            <ThemeToggle />
            <Avatar name="Mamadou Ndiaye" />
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-6 py-8">
        {/* Titre */}
        <section>
          <p className="text-accent-hover text-xs font-semibold tracking-widest uppercase">
            Design system · Sprint 2
          </p>
          <h1 className="text-ink mt-1 text-2xl font-semibold tracking-tight">
            Tableau de bord — portefeuille crédits
          </h1>
          <p className="text-muted mt-1 max-w-2xl text-sm">
            Composants de base : KPIs, tableau de données, badges d&apos;état, formulaires, onglets
            et dialogue — typographie Inter, chiffres tabulaires, contraste AA.
          </p>
        </section>

        {/* KPIs */}
        <section
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Indicateurs clés"
        >
          <StatCard
            label="Portefeuille en cours"
            value={fmt(3_650_000)}
            delta={{ value: '4,2 %', direction: 'up', positive: true }}
            hint="vs mois dernier"
            tone="brand"
          />
          <StatCard
            label="Épargne collectée"
            value={fmt(2_180_000)}
            delta={{ value: '1,8 %', direction: 'up', positive: true }}
            hint="ce mois"
            tone="success"
          />
          <StatCard
            label="Impayés > 30 j"
            value={fmt(450_000)}
            delta={{ value: '2 dossiers', direction: 'up', positive: false }}
            hint="à relancer"
            tone="danger"
          />
          <StatCard
            label="Taux de remboursement"
            value="96,4 %"
            delta={{ value: '0,6 pt', direction: 'up', positive: true }}
            hint="objectif 95 %"
            tone="terracotta"
          />
        </section>

        {/* Tableau portefeuille */}
        <Card
          title="Portefeuille crédits"
          subtitle="5 contrats · tri par colonne · montants alignés à droite"
          actions={
            <>
              <Button variant="secondary" size="sm" onClick={() => setFormSent(false)}>
                Exporter
              </Button>
              <Button size="sm" onClick={() => setModalOpen(true)}>
                Nouveau crédit
              </Button>
            </>
          }
        >
          <DataTable columns={columns} data={loans} rowKey={r => r.id} />
        </Card>

        {/* Formulaires + onglets + badges */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title="Nouveau prospect" subtitle="Formulaire — champs, devises, validation">
            <form
              className="space-y-4"
              onSubmit={e => {
                e.preventDefault();
                setFormSent(true);
              }}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Nom complet"
                  placeholder="ex. Awa Diop"
                  required
                  autoComplete="name"
                />
                <PhoneInput
                  label="Téléphone"
                  value={phone}
                  onChange={setPhone}
                  error={
                    formSent && !phone
                      ? 'Le numéro de téléphone est requis pour qualifier ce prospect.'
                      : undefined
                  }
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label="Produit envisagé"
                  placeholder="Choisir un produit…"
                  value={product}
                  onChange={e => setProduct(e.target.value)}
                  options={[
                    { value: 'commerce', label: 'Crédit commerce' },
                    { value: 'groupe', label: 'Crédit groupe' },
                    { value: 'micro', label: 'Micro-entreprise' },
                    { value: 'epargne', label: 'Épargne' },
                  ]}
                />
                <Input
                  label="Montant demandé"
                  type="number"
                  min={0}
                  prefix="FCFA"
                  placeholder="250 000"
                />
              </div>
              {formSent ? (
                <p
                  role="status"
                  className="bg-success-bg text-success rounded-md px-3 py-2 text-sm font-medium"
                >
                  Prospect enregistré — passage en qualification (étape 2 du parcours).
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button variant="ghost" type="reset" onClick={() => setFormSent(false)}>
                  Annuler
                </Button>
                <Button type="submit" isLoading={false}>
                  Enregistrer le prospect
                </Button>
              </div>
            </form>
          </Card>

          <div className="space-y-6">
            <Card title="États & badges" subtitle="Icône + libellé — jamais la couleur seule">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone="success" label="Validé" />
                <StatusBadge tone="warning" label="En attente" />
                <StatusBadge tone="danger" label="Bloqué" />
                <StatusBadge tone="info" label="En cours" />
                <Badge tone="brand">KYC vérifié</Badge>
                <Badge tone="neutral">Prospect</Badge>
              </div>
            </Card>

            <Card title="Onglets" subtitle="Navigation clavier (flèches ← →)">
              <Tabs
                ariaLabel="Détails du dossier"
                tabs={[
                  {
                    id: 'info',
                    label: 'Informations',
                    badge: 1,
                    content: (
                      <p className="text-muted text-sm">
                        Fiche client, coordonnées et rattachement d&apos;agence. Les champs
                        sensibles demandent une double validation.
                      </p>
                    ),
                  },
                  {
                    id: 'hist',
                    label: 'Historique',
                    content: (
                      <p className="text-muted text-sm">
                        Opérations, relances et changements d&apos;état — tout est tracé dans
                        l&apos;audit.
                      </p>
                    ),
                  },
                  {
                    id: 'docs',
                    label: 'Documents',
                    badge: 3,
                    content: (
                      <p className="text-muted text-sm">
                        Pièces KYC (CNI, justificatifs) conservées 5 ans après la fin de la
                        relation.
                      </p>
                    ),
                  },
                ]}
              />
            </Card>
          </div>
        </section>

        {/* Pied */}
        <footer className="border-hairline text-muted border-t pt-6 text-xs">
          Asuka — design system SP2-T2 · tokens, 10 composants, Storybook · direction : sobre,
          financière, accessible.
        </footer>
      </main>

      {/* Dialogue */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Nouveau crédit"
        description="Le dossier passera par l'évaluation, puis le comité (double validation + OTP)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button onClick={() => setModalOpen(false)}>Créer la demande</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Client" placeholder="Rechercher un client…" />
          <div className="grid grid-cols-2 gap-4">
            <Input label="Montant" prefix="FCFA" placeholder="250 000" />
            <Input label="Durée (mois)" type="number" defaultValue={12} />
          </div>
          <Select
            label="Produit"
            options={[
              { value: 'commerce', label: 'Crédit commerce' },
              { value: 'groupe', label: 'Crédit groupe' },
            ]}
          />
        </div>
      </Modal>
    </div>
  );
}
