// Fiche d'une tontine en mode démo : mêmes onglets que la fiche réelle
// (TontineDetailModal) — Aperçu, Membres, Sessions, Gérer — avec des données fictives
// cohérentes entre elles. Les actions sont visibles mais désactivées.
'use client';

import { ActionGroup, Badge, DemoNotice, FactRow, RecordList, RecordPanel, StatStrip } from '../ui';

export interface DemoTontineRow {
  id: string;
  nom: string;
  membres: number;
  cotisation: number;
  prochaineLevee: string;
  statut: 'en_cours' | 'complete' | 'paused';
}

interface DemoSetup {
  periodicity: string;
  cycleLength: number;
  /** Nombre de levées déjà closes. */
  done: number;
  /** Date de la première session (UTC). */
  start: string;
  penalty: number;
  graceDays: number;
}

/** Réglages fictifs par tontine. `membres` de la liste = `cycleLength` (un membre par session). */
export const DEMO_TONTINE_SETUP: Record<string, DemoSetup> = {
  'TN-301': {
    periodicity: 'Mensuelle',
    cycleLength: 12,
    done: 4,
    start: '2026-04-15',
    penalty: 2000,
    graceDays: 3,
  },
  'TN-302': {
    periodicity: 'Hebdomadaire',
    cycleLength: 24,
    done: 9,
    start: '2026-06-01',
    penalty: 500,
    graceDays: 1,
  },
  'TN-303': {
    periodicity: 'Mensuelle',
    cycleLength: 10,
    done: 6,
    start: '2025-12-10',
    penalty: 5000,
    graceDays: 5,
  },
  'TN-304': {
    periodicity: 'Mensuelle',
    cycleLength: 12,
    done: 12,
    start: '2025-03-05',
    penalty: 1000,
    graceDays: 3,
  },
};

const DEMO_NAMES = [
  'Awa Diop',
  'Mamadou Sow',
  'Fatou Ndiaye',
  'Ousmane Ba',
  'Aminata Fall',
  'Cheikh Gueye',
  'Khady Sarr',
  'Moussa Diallo',
  'Ndèye Mbaye',
  'Ibrahima Sène',
  'Rokhaya Faye',
  'Abdou Thiam',
  'Marième Sy',
  'Pape Ndoye',
  'Adja Kane',
  'Samba Diouf',
  'Bineta Seck',
  'Modou Lô',
  'Coumba Ndir',
  'Serigne Fall',
  'Dieynaba Gaye',
  'Alioune Badiane',
  'Seynabou Camara',
  'Lamine Cissé',
];

const fcfa = (v: number): string => `${v.toLocaleString('fr-FR')} FCFA`;

/** Montant en millions, lisible dans une case d'indicateur (2 400 000 → « 2,4 »). */
const millions = (v: number): string =>
  (v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

const fmtDate = (d: Date): string =>
  d.toLocaleDateString('fr-FR', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** Date de la session n (0 = première), selon la périodicité de la tontine. */
function sessionDate(setup: DemoSetup, index: number): Date {
  const d = new Date(`${setup.start}T00:00:00Z`);
  if (setup.periodicity === 'Hebdomadaire') d.setUTCDate(d.getUTCDate() + 7 * index);
  else d.setUTCMonth(d.getUTCMonth() + index);
  return d;
}

type Cotisation = 'payee' | 'retard' | 'a_payer';

/** État de cotisation fictif d'un membre pour la session en cours (déterministe). */
function demoCotisation(member: number, session: number): Cotisation {
  const r = (member + session) % 6;
  if (r === 0) return 'retard';
  if (r === 5) return 'a_payer';
  return 'payee';
}

const COTISATION_META: Record<
  Cotisation,
  { label: string; tone: 'success' | 'warning' | 'neutral' }
> = {
  payee: { label: 'Payée', tone: 'success' },
  retard: { label: 'En retard', tone: 'warning' },
  a_payer: { label: 'À payer', tone: 'neutral' },
};

export function TontineDemoPanel({
  tontine,
  onClose,
}: {
  tontine: DemoTontineRow | null;
  onClose: () => void;
}) {
  const setup = tontine ? DEMO_TONTINE_SETUP[tontine.id] : undefined;
  if (!tontine || !setup) return null;

  const closed = tontine.statut === 'complete';
  const paused = tontine.statut === 'paused';
  const pot = tontine.cotisation * tontine.membres;
  const current = closed ? null : setup.done + 1;
  const members = Array.from({ length: tontine.membres }, (_, i) => ({
    rank: i + 1,
    name: DEMO_NAMES[i] ?? `Membre ${i + 1}`,
  }));
  const retards = current
    ? members.filter(m => demoCotisation(m.rank, current) === 'retard').length
    : 0;
  const statusLabel = closed ? 'cycle terminé' : paused ? 'suspendue' : 'cycle en cours';
  const nextBeneficiary = closed ? null : (DEMO_NAMES[setup.done] ?? `Membre ${setup.done + 1}`);

  const sessions = Array.from({ length: setup.cycleLength }, (_, i) => {
    const n = i + 1;
    const levee = n <= setup.done;
    const enCours = !levee && n === current;
    return {
      n,
      date: sessionDate(setup, i),
      beneficiary: DEMO_NAMES[i] ?? `Membre ${n}`,
      levee,
      enCours,
    };
  });

  return (
    <RecordPanel
      open
      onClose={onClose}
      title={tontine.nom}
      subtitle={`${fcfa(tontine.cotisation)} · ${setup.periodicity.toLowerCase()} · ${setup.cycleLength} sessions · ${statusLabel}`}
      tabs={[
        {
          id: 'apercu',
          label: 'Aperçu',
          content: (
            <div className="space-y-6">
              <StatStrip
                ariaLabel="Indicateurs de la tontine"
                items={[
                  {
                    label: 'Levées faites',
                    value: `${setup.done} / ${setup.cycleLength}`,
                    hint: closed ? 'toutes levées' : `${setup.cycleLength - setup.done} restantes`,
                  },
                  {
                    label: 'Pot par levée',
                    value: millions(pot),
                    unit: 'M FCFA',
                    hint: 'cotisations × membres',
                  },
                  {
                    label: 'Versé à ce jour',
                    value: millions(setup.done * pot),
                    unit: 'M FCFA',
                    hint: 'pots des levées closes',
                  },
                  {
                    label: 'En retard',
                    value: String(retards),
                    tone: retards > 0 ? 'alert' : 'default',
                    hint: current ? `session ${current}` : 'aucune session ouverte',
                  },
                ]}
              />
              <dl>
                <FactRow label="Cotisation par session">{fcfa(tontine.cotisation)}</FactRow>
                <FactRow label="Périodicité">{setup.periodicity}</FactRow>
                <FactRow label="Membres">{`${tontine.membres} / ${setup.cycleLength}`}</FactRow>
                <FactRow label="Pénalité de retard">{fcfa(setup.penalty)}</FactRow>
                <FactRow label="Délai de grâce">{`${setup.graceDays} j`}</FactRow>
                <FactRow label="Prochaine levée">{closed ? '—' : tontine.prochaineLevee}</FactRow>
                <FactRow label="Bénéficiaire suivant">{nextBeneficiary ?? '—'}</FactRow>
              </dl>
            </div>
          ),
        },
        {
          id: 'membres',
          label: 'Membres',
          content: (
            <RecordList
              ariaLabel="Membres du cycle"
              empty="Aucun membre."
              items={members.map(m => {
                const received = m.rank <= setup.done;
                const cotisation = current ? demoCotisation(m.rank, current) : null;
                return {
                  key: String(m.rank),
                  title: m.name,
                  meta: `Rang ${m.rank} · ${received ? 'pot reçu' : 'pas encore levé'}`,
                  trailing: cotisation ? (
                    <Badge tone={COTISATION_META[cotisation].tone}>
                      {COTISATION_META[cotisation].label}
                    </Badge>
                  ) : null,
                };
              })}
            />
          ),
        },
        {
          id: 'sessions',
          label: 'Sessions',
          content: (
            <RecordList
              ariaLabel="Calendrier des sessions"
              empty="Aucune session planifiée."
              items={sessions.map(s => ({
                key: String(s.n),
                title: `Session ${s.n} — ${fmtDate(s.date)}`,
                meta: s.levee
                  ? `Bénéficiaire : ${s.beneficiary} · pot ${fcfa(pot)}`
                  : `Bénéficiaire prévu : ${s.beneficiary}`,
                trailing: (
                  <Badge tone={s.levee ? 'success' : s.enCours ? 'brand' : 'neutral'}>
                    {s.levee
                      ? 'Levée'
                      : s.enCours
                        ? paused
                          ? 'Suspendue'
                          : 'En cours'
                        : 'À venir'}
                  </Badge>
                ),
              }))}
            />
          ),
        },
        {
          id: 'gerer',
          label: 'Gérer',
          content: (
            <div className="space-y-8">
              <DemoNotice>
                Mode démo : les actions sont visibles mais désactivées. Connecté à l’API, cet onglet
                ajoute des membres, planifie les sessions, encaisse les cotisations et lève le pot.
              </DemoNotice>
              <ActionGroup
                title="Membres"
                items={[
                  {
                    label: 'Ajouter un membre',
                    description: 'Client au KYC validé, avant le premier calendrier.',
                    disabled: true,
                    onClick: () => undefined,
                  },
                ]}
              />
              <ActionGroup
                title="Cycle"
                empty={
                  closed ? 'Ce cycle est clôturé.' : 'Le cycle se clôture après la dernière levée.'
                }
                items={
                  closed
                    ? []
                    : [
                        {
                          label: 'Clôturer le cycle',
                          description: 'Toutes les sessions sont levées. Action définitive.',
                          tone: 'danger',
                          disabled: true,
                          onClick: () => undefined,
                        },
                      ]
                }
              />
            </div>
          ),
        },
      ]}
    />
  );
}
