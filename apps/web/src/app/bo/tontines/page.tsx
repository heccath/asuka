// Tontines (P2 — point-systeme-complet.md) : cycles d'épargne rotative —
// liste, création, cotisation et clôture de levée. Branché sur /api/v1/tontines
// en mode réel ; données de démonstration en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { TontineDetailModal } from '../../../components/tontines/TontineDetailModal';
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
import { DetailGrid } from '../../../components/ui/DetailGrid';
import { ApiError } from '../../../lib/api';
import { createTontineApi, fetchTontines, type ApiTontine } from '../../../lib/tontines';

interface TontineRow {
  id: string;
  nom: string;
  cycle: string;
  membres: number;
  cotisation: number;
  prochaineLevee: string;
  statut: 'en_cours' | 'complete' | 'paused';
}

const DEMO_TONTINES: TontineRow[] = [
  {
    id: 'TN-301',
    nom: 'Tontine Dakar Centre',
    cycle: 'Mensuel · 12 levées',
    membres: 12,
    cotisation: 50_000,
    prochaineLevee: '15/08/2026',
    statut: 'en_cours',
  },
  {
    id: 'TN-302',
    nom: 'Tontine des commerçantes',
    cycle: 'Hebdomadaire · 24 levées',
    membres: 24,
    cotisation: 25_000,
    prochaineLevee: '18/08/2026',
    statut: 'en_cours',
  },
  {
    id: 'TN-303',
    nom: 'Tontine Pikine Nord',
    cycle: 'Mensuel · 10 levées',
    membres: 10,
    cotisation: 100_000,
    prochaineLevee: '—',
    statut: 'paused',
  },
  {
    id: 'TN-304',
    nom: 'Tontine Thiès',
    cycle: 'Mensuel · 12 levées',
    membres: 12,
    cotisation: 40_000,
    prochaineLevee: '—',
    statut: 'complete',
  },
];

const STATUS_META: Record<
  TontineRow['statut'],
  { label: string; tone: 'success' | 'neutral' | 'warning' }
> = {
  en_cours: { label: 'En cours', tone: 'success' },
  complete: { label: 'Terminée', tone: 'neutral' },
  paused: { label: 'Suspendue', tone: 'warning' },
};

export default function TontinesPage() {
  const { isDemo, permissions } = useSession();
  const can = (action: string) =>
    permissions.some(p => p.module === 'tontines' && p.action === action);
  const canCreate = can('creer');
  const canExecute = can('executer');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [createSessions, setCreateSessions] = useState('12');
  const [createPeriodicity, setCreatePeriodicity] = useState('mensuelle');
  const [createPenalty, setCreatePenalty] = useState('');
  const [createGrace, setCreateGrace] = useState('');
  const [tontines, setTontines] = useState<TontineRow[]>(DEMO_TONTINES);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createNom, setCreateNom] = useState('');
  const [createCotisation, setCreateCotisation] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createSent, setCreateSent] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [selected, setSelected] = useState<TontineRow | null>(null);
  const [levySent, setLevySent] = useState(false);

  const toRows = (list: ApiTontine[]): TontineRow[] =>
    list.map(t => ({
      id: t.id,
      nom: t.name,
      cycle: `${t.periodicity} · ${t.cycleLength} levées`,
      membres: t.members,
      cotisation: Number(t.contribution),
      prochaineLevee: '—',
      statut: t.status === 'actif' ? 'en_cours' : t.status === 'cloture' ? 'complete' : 'paused',
    }));

  const refresh = async () => {
    try {
      setTontines(toRows(await fetchTontines()));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de charger les tontines.');
    }
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const list: ApiTontine[] = await fetchTontines();
        setTontines(toRows(list));
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les tontines.');
      }
    })();
  }, [isDemo]);

  const createTontine = async () => {
    const cotisation = Number(createCotisation);
    if (!createNom.trim() || !Number.isFinite(cotisation) || cotisation <= 0) return;
    setCreateBusy(true);
    setCreateError(null);
    try {
      if (!isDemo) {
        await createTontineApi({
          name: createNom,
          contribution: cotisation,
          cycleLength: Number(createSessions) || 12,
          periodicity: createPeriodicity,
          penaltyAmount: Number(createPenalty) || 0,
          graceDays: Number(createGrace) || 0,
        });
        await refresh();
      } else {
        setTontines(prev => [
          ...prev,
          {
            id: `TN-${prev.length + 1}`,
            nom: createNom,
            cycle: 'Mensuel · 12 levées',
            membres: 0,
            cotisation,
            prochaineLevee: '—',
            statut: 'en_cours',
          },
        ]);
      }
      setCreateSent(true);
      setTimeout(() => setCreateOpen(false), 1400);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible — réessayez.');
    } finally {
      setCreateBusy(false);
    }
  };

  const closeLevy = (row: TontineRow) => {
    void row;
    setLevySent(true);
    setTimeout(() => {
      setSelected(null);
      setLevySent(false);
    }, 1400);
  };

  const columns: Column<TontineRow>[] = [
    {
      key: 'nom',
      header: 'Tontine',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
    { key: 'cycle', header: 'Cycle', render: row => row.cycle },
    { key: 'membres', header: 'Membres', align: 'center', render: row => row.membres },
    {
      key: 'cotisation',
      header: 'Cotisation',
      align: 'right',
      render: row => <span className="tabular">{row.cotisation.toLocaleString('fr-FR')} FCFA</span>,
    },
    {
      key: 'prochaineLevee',
      header: 'Prochaine levée',
      align: 'right',
      render: row => row.prochaineLevee,
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · IMF Dakar"
        title="Tontines"
        description={
          <>
            Épargne rotative — cycles, cotisations et levées.{' '}
            {liveLoaded
              ? 'Synchronisé avec l’API.'
              : isDemo
                ? 'Mode démo : données fictives.'
                : 'Chargement…'}
          </>
        }
        actions={
          isDemo || canCreate ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Nouveau cycle
            </Button>
          ) : null
        }
      />

      {error ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Tontines actives"
          value={String(tontines.filter(t => t.statut === 'en_cours').length)}
          delta={isDemo ? { value: '+2', direction: 'up', positive: true } : undefined}
          hint="en cours"
          tone="brand"
        />
        <StatCard
          label="Membres engagés"
          value={String(tontines.reduce((s, t) => s + t.membres, 0))}
          hint="tous cycles confondus"
          tone="success"
        />
        <StatCard
          label="Cotisations collectées"
          value={isDemo ? '48,6 M FCFA' : '—'}
          hint={isDemo ? 'année en cours' : 'non exposé par l’API'}
          tone="neutral"
        />
        <StatCard
          label="Prochaines levées"
          value={isDemo ? '6' : '—'}
          hint={isDemo ? 'dans les 7 jours' : 'non exposé par l’API'}
          tone="neutral"
        />
      </div>

      <Card
        title="Cycles en cours"
        subtitle={`${tontines.length} tontine(s) — clic sur une ligne pour gérer membres, sessions et cotisations`}
      >
        <DataTable
          columns={columns}
          data={tontines}
          rowKey={r => r.id}
          onRowClick={row => (isDemo ? setSelected(row) : setDetailId(row.id))}
        />
      </Card>

      {/* Création d'un cycle */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouveau cycle de tontine"
        description="Cycle rotatif mensuel — la cotisation est identique pour tous les membres."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={
                !createNom.trim() ||
                !createCotisation ||
                Number(createCotisation) <= 0 ||
                createBusy
              }
              isLoading={createBusy}
              onClick={() => void createTontine()}
            >
              Créer le cycle
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {createError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {createError}
            </p>
          ) : null}
          {createSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Cycle créé — ajoutez les membres puis planifiez les sessions depuis la fiche.
            </p>
          ) : null}
          <Input
            label="Nom de la tontine"
            placeholder="ex. Tontine des taxis"
            value={createNom}
            onChange={e => setCreateNom(e.target.value)}
          />
          <Input
            label="Cotisation par session"
            type="number"
            min={0}
            prefix="FCFA"
            value={createCotisation}
            onChange={e => setCreateCotisation(e.target.value)}
          />
          <Select
            label="Périodicité"
            value={createPeriodicity}
            onChange={e => setCreatePeriodicity(e.target.value)}
            options={[
              { label: 'Hebdomadaire', value: 'hebdomadaire' },
              { label: 'Quinzaine', value: 'quinzienne' },
              { label: 'Mensuelle', value: 'mensuelle' },
              { label: 'Trimestrielle', value: 'trimestrielle' },
            ]}
          />
          <Input
            label="Nombre de sessions (= nombre de membres)"
            type="number"
            min={2}
            value={createSessions}
            onChange={e => setCreateSessions(e.target.value)}
          />
          <Input
            label="Pénalité de retard"
            type="number"
            min={0}
            prefix="FCFA"
            value={createPenalty}
            onChange={e => setCreatePenalty(e.target.value)}
          />
          <Input
            label="Délai de grâce (jours)"
            type="number"
            min={0}
            value={createGrace}
            onChange={e => setCreateGrace(e.target.value)}
          />
        </div>
      </Modal>

      <TontineDetailModal
        key={detailId ?? 'none'}
        tontineId={detailId}
        canCreate={canCreate}
        canExecute={canExecute}
        onClose={() => setDetailId(null)}
        onChanged={() => void refresh()}
      />

      {/* Levée (démonstration) */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Levée — ${selected.nom}` : 'Levée'}
        description={
          selected
            ? `Cotisation ${selected.cotisation.toLocaleString('fr-FR')} FCFA · ${selected.membres} membre(s).`
            : undefined
        }
        footer={
          selected ? (
            <>
              <Button variant="secondary" onClick={() => setSelected(null)}>
                Annuler
              </Button>
              <Button onClick={() => void closeLevy(selected)}>Clôturer la levée</Button>
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            {levySent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
              >
                Levée clôturée — pot versé au gagnant, session suivante ouverte.
              </p>
            ) : null}
            <DetailGrid
              items={[
                ['Cycle', selected.cycle],
                ['Membres', String(selected.membres)],
                ['Cotisation', selected.cotisation.toLocaleString('fr-FR') + ' FCFA'],
                [
                  'Pot estimé',
                  (selected.cotisation * selected.membres).toLocaleString('fr-FR') + ' FCFA',
                ],
              ]}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
