// Supervision plateforme (Phases B + E4 — super admin) : santé des opérateurs
// et sessions de support. Branché sur l'API réelle /api/v1/platform/supervision
// + support-sessions (fonctions SECURITY DEFINER, gate jeton plateforme) hors
// mode démo. Données de démonstration en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';
import { DetailGrid, RowAction } from '../../../components/ui/DetailGrid';
import { ApiError } from '../../../lib/api';
import {
  closeSupportSessionApi,
  fetchSupervision,
  fetchSupportSessions,
  openSupportSessionApi,
  type SupervisionRow,
  type SupportSessionRow,
} from '../../../lib/supervision';

interface HealthRow {
  id: string;
  tenant: string;
  statut: 'ok' | 'alerte' | 'critique';
  usersActifs: number;
  structures: number;
  contractsActifs: number;
  clients: number;
  detail: string;
  derniereActivite: string;
}

const DEMO_HEALTH: HealthRow[] = [
  {
    id: 'T-1',
    tenant: 'PILOT1 · IMF Soleil',
    statut: 'ok',
    usersActifs: 42,
    structures: 5,
    contractsActifs: 120,
    clients: 3400,
    detail: 'CA 4,8 M',
    derniereActivite: 'il y a 5 min',
  },
  {
    id: 'T-2',
    tenant: 'DEMO · IMF Dakar',
    statut: 'ok',
    usersActifs: 28,
    structures: 3,
    contractsActifs: 85,
    clients: 2100,
    detail: 'CA 3,1 M',
    derniereActivite: 'il y a 12 min',
  },
  {
    id: 'T-3',
    tenant: 'RECIT2 · IMF Nord',
    statut: 'alerte',
    usersActifs: 9,
    structures: 2,
    contractsActifs: 34,
    clients: 890,
    detail: 'CA 0,9 M',
    derniereActivite: 'il y a 2 h',
  },
  {
    id: 'T-4',
    tenant: 'SOLEIL · Microfinance SA',
    statut: 'critique',
    usersActifs: 0,
    structures: 1,
    contractsActifs: 0,
    clients: 0,
    detail: 'CA —',
    derniereActivite: 'il y a 3 j',
  },
];

const STATUS_META: Record<
  HealthRow['statut'],
  { label: string; tone: 'success' | 'warning' | 'danger' }
> = {
  ok: { label: 'Sain', tone: 'success' },
  alerte: { label: 'Alerte', tone: 'warning' },
  critique: { label: 'Critique', tone: 'danger' },
};

function fromApi(row: SupervisionRow): HealthRow {
  const statut: HealthRow['statut'] =
    row.status !== 'actif'
      ? 'critique'
      : row.wizard_done < row.wizard_total || row.impaye_facturation > 0
        ? 'alerte'
        : 'ok';
  return {
    id: row.id,
    tenant: `${row.code} · ${row.name}`,
    statut,
    usersActifs: row.users,
    structures: row.structures,
    contractsActifs: row.contracts_actifs,
    clients: row.clients,
    detail: `Wizard ${row.wizard_done}/${row.wizard_total} · Produits ${row.products}`,
    derniereActivite: row.derniere_activite ?? '—',
  };
}

export default function PfSupervisionPage() {
  const { isDemo } = useSession();

  const [liveRows, setLiveRows] = useState<SupervisionRow[] | null>(null);
  const [liveSessions, setLiveSessions] = useState<SupportSessionRow[]>([]);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [selected, setSelected] = useState<HealthRow | null>(null);
  const [sessionOpen, setSessionOpen] = useState(false);
  const [sessionTenant, setSessionTenant] = useState('');
  const [sessionReason, setSessionReason] = useState('');
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionSent, setSessionSent] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const closeSession = async (sessionId: string) => {
    try {
      await closeSupportSessionApi(sessionId);
      setLiveSessions(await fetchSupportSessions());
    } catch {
      // session déjà clôturée ou réseau — on ignore
    }
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const [rows, sessions] = await Promise.all([fetchSupervision(), fetchSupportSessions()]);
        setLiveRows(rows);
        setLiveSessions(sessions);
        setLiveError(null);
      } catch (err) {
        setLiveError(
          err instanceof ApiError ? err.message : 'Impossible de charger la supervision.'
        );
      }
    })();
  }, [isDemo]);

  const shown = liveRows ? liveRows.map(fromApi) : isDemo ? DEMO_HEALTH : [];

  const openSessionModal = () => {
    setSessionOpen(true);
    setSessionTenant(shown[0]?.id ?? '');
    setSessionReason('');
    setSessionSent(false);
    setSessionError(null);
  };

  const submitSession = async () => {
    setSessionBusy(true);
    setSessionError(null);
    try {
      if (!isDemo) {
        await openSupportSessionApi({
          tenantId: sessionTenant,
          reason: sessionReason || 'Assistance demandée par le super admin.',
        });
        setLiveSessions(await fetchSupportSessions());
      }
      setSessionSent(true);
      setTimeout(() => setSessionOpen(false), 1400);
    } catch (err) {
      setSessionError(err instanceof ApiError ? err.message : 'Ouverture impossible — réessayez.');
    } finally {
      setSessionBusy(false);
    }
  };

  const columns: Column<HealthRow>[] = [
    {
      key: 'tenant',
      header: 'Opérateur',
      sortable: true,
      render: row => <span className="font-medium">{row.tenant}</span>,
    },
    {
      key: 'statut',
      header: 'Santé',
      align: 'center',
      render: row => (
        <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>
      ),
    },
    {
      key: 'usersActifs',
      header: 'Utilisateurs actifs',
      align: 'center',
      render: row => row.usersActifs,
    },
    {
      key: 'detail',
      header: 'Détail',
      render: row => <span className="text-xs text-slate-400">{row.detail}</span>,
    },
    {
      key: 'derniereActivite',
      header: 'Dernière activité',
      align: 'right',
      render: row => row.derniereActivite,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Console plateforme"
        title="Supervision"
        description={
          <>
            Santé des opérateurs, KPI d&apos;usage et sessions de support.{' '}
            {liveRows
              ? 'Synchronisé avec l’API.'
              : isDemo
                ? 'Mode démo : données fictives.'
                : 'Chargement…'}
          </>
        }
        actions={
          <Button size="sm" onClick={openSessionModal}>
            Ouvrir une session de support
          </Button>
        }
      />

      {liveError ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {liveError}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Opérateurs sains"
          value={String(shown.filter(r => r.statut === 'ok').length)}
          tone="success"
        />
        <StatCard
          label="En alerte"
          value={String(shown.filter(r => r.statut === 'alerte').length)}
          tone="warning"
        />
        <StatCard
          label="Critiques"
          value={String(shown.filter(r => r.statut === 'critique').length)}
          tone="danger"
        />
        <StatCard
          label="Sessions support actives"
          value={String(
            liveRows
              ? liveSessions.filter(s => s.status_effectif === 'active').length
              : isDemo
                ? 7
                : 0
          )}
          tone="neutral"
        />
      </div>

      <Card title="Santé des opérateurs" subtitle={`${shown.length} opérateur(s)`}>
        <DataTable
          columns={columns}
          data={shown}
          rowKey={r => r.id}
          onRowClick={row => setSelected(row)}
        />
      </Card>

      {/* Sessions de support actives */}
      {liveRows && liveSessions.length > 0 ? (
        <Card
          title="Sessions de support"
          subtitle="Sessions ouvertes par le support ou le super admin"
        >
          <DataTable
            columns={[
              {
                key: 'tenant_code',
                header: 'Opérateur',
                render: row => <Badge tone="brand">{row.tenant_code}</Badge>,
              },
              { key: 'opened_by_email', header: 'Ouverte par', render: row => row.opened_by_email },
              { key: 'reason', header: 'Motif', render: row => row.reason },
              {
                key: 'opened_at',
                header: 'Ouverte le',
                render: row => new Date(row.opened_at).toLocaleString('fr-FR'),
              },
              {
                key: 'actions',
                header: '',
                align: 'right',
                render: row =>
                  row.status_effectif === 'active' ? (
                    <RowAction
                      label="Clôturer"
                      tone="danger"
                      onClick={() => void closeSession(row.id)}
                    >
                      <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
                        <path
                          fillRule="evenodd"
                          d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8.28 7.22a.75.75 0 0 0-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 1 0 1.06 1.06L10 11.06l1.72 1.72a.75.75 0 1 0 1.06-1.06L11.06 10l1.72-1.72a.75.75 0 0 0-1.06-1.06L10 8.94 8.28 7.22Z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </RowAction>
                  ) : null,
              },
            ]}
            data={liveSessions}
            rowKey={r => r.id}
          />
        </Card>
      ) : null}

      {/* Détail santé */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Santé — ${selected.tenant}` : 'Santé'}
        description={selected ? `Statut : ${STATUS_META[selected.statut].label}` : undefined}
        footer={
          selected ? (
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {selected ? (
          <DetailGrid
            items={[
              ['Opérateur', selected.tenant],
              ['Santé', STATUS_META[selected.statut].label],
              ['Utilisateurs actifs', String(selected.usersActifs)],
              ['Structures', String(selected.structures)],
              ['Contrats actifs', String(selected.contractsActifs)],
              ['Clients', String(selected.clients)],
              ['Détail', selected.detail],
              ['Dernière activité', selected.derniereActivite],
            ]}
          />
        ) : null}
      </Modal>

      {/* Session de support */}
      <Modal
        open={sessionOpen}
        onClose={() => setSessionOpen(false)}
        title="Ouvrir une session de support"
        description="Accès temporaire à l'environnement d'un opérateur (traçabilité complète)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setSessionOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={(!isDemo && !sessionTenant) || sessionBusy}
              isLoading={sessionBusy}
              onClick={() => void submitSession()}
            >
              Ouvrir la session
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {sessionError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {sessionError}
            </p>
          ) : null}
          {sessionSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Session de support ouverte — expirera dans 30 minutes, chaque action est journalisée.
            </p>
          ) : null}
          {!isDemo ? (
            <Select
              label="Opérateur"
              value={sessionTenant}
              onChange={e => setSessionTenant(e.target.value)}
              options={shown.map(r => ({ value: r.id, label: r.tenant }))}
            />
          ) : (
            <p className="text-sm text-slate-400">
              Choisissez un opérateur et confirmez — chaque action de la session est journalisée
              dans l&apos;audit (migration 0017).
            </p>
          )}
          <Input
            label="Motif (optionnel)"
            placeholder="ex. Aide à la clôture de caisse"
            value={sessionReason}
            onChange={e => setSessionReason(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
