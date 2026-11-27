// Détail d'une tontine : membres, calendrier des sessions, cotisations par session
// (payé / en retard / défaut), levée et clôture du cycle. Chemin nominal : API réelle.
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { ApiError } from '../../lib/api';
import { fetchCashRegisters, type ApiCashRegister } from '../../lib/cash';
import { fetchClients, type ApiKycRow } from '../../lib/kyc';
import {
  addTontineMemberApi,
  closeTontineCycleApi,
  contributeTontineApi,
  fetchTontineDetail,
  levyTontineApi,
  planTontineSessionsApi,
  recordTontineDefaultApi,
  type ApiTontineDetail,
} from '../../lib/tontines';
import { TontineSessionsCalendar } from '../calendars/TontineSessionsCalendar';
import { ActionGroup, Badge, Button, FactRow, Input, RecordPanel, Select, StatStrip } from '../ui';

export interface TontineDetailModalProps {
  tontineId: string | null;
  canCreate: boolean;
  canExecute: boolean;
  onClose: () => void;
  onChanged: () => void;
}

const fcfa = (v: string | number | null | undefined): string =>
  `${Number(v ?? 0).toLocaleString('fr-FR')} FCFA`;

const fmtDate = (d: string): string => new Date(d).toLocaleDateString('fr-FR', { timeZone: 'UTC' });

/** Montant en millions, lisible dans une case d'indicateur (2 400 000 → « 2,4 »). */
const millions = (v: number): string =>
  (v / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });

function errMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Action impossible — réessayez.';
}

export type PaymentState = 'payee' | 'retard' | 'defaut' | 'a_payer';

/** État de cotisation d'un membre pour une session. */
export function paymentState(
  c: { status: string; late: boolean } | undefined,
  sessionDate: string,
  graceDays: number,
  today: string = new Date().toISOString().slice(0, 10)
): PaymentState {
  if (c?.status === 'defaut') return 'defaut';
  if (c?.status === 'payee') return c.late ? 'retard' : 'payee';
  const due = new Date(`${sessionDate.slice(0, 10)}T00:00:00Z`);
  due.setUTCDate(due.getUTCDate() + graceDays);
  return today > due.toISOString().slice(0, 10) ? 'retard' : 'a_payer';
}

const STATE_META: Record<
  PaymentState,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  payee: { label: 'Payée', tone: 'success' },
  retard: { label: 'En retard', tone: 'warning' },
  defaut: { label: 'Défaut', tone: 'danger' },
  a_payer: { label: 'À payer', tone: 'neutral' },
};

export function TontineDetailModal({
  tontineId,
  canCreate,
  canExecute,
  onClose,
  onChanged,
}: TontineDetailModalProps) {
  const [detail, setDetail] = useState<ApiTontineDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [clients, setClients] = useState<ApiKycRow[]>([]);
  const [registers, setRegisters] = useState<ApiCashRegister[]>([]);
  const [clientId, setClientId] = useState('');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [sessionNo, setSessionNo] = useState<number | null>(null);
  const [registerId, setRegisterId] = useState('');
  const [defaultFor, setDefaultFor] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const applyDetail = useCallback((d: ApiTontineDetail) => {
    setDetail(d);
    setSessionNo(prev => {
      if (prev) return prev;
      const open = d.sessions.find(s => s.status !== 'cloturee');
      return open?.sessionNo ?? d.sessions[0]?.sessionNo ?? null;
    });
    setError(null);
  }, []);

  const reload = async (id: string) => {
    try {
      applyDetail(await fetchTontineDetail(id));
    } catch (err) {
      setError(errMessage(err));
    }
  };

  useEffect(() => {
    if (!tontineId) return;
    void fetchTontineDetail(tontineId)
      .then(d => applyDetail(d))
      .catch((err: unknown) => setError(errMessage(err)));
    if (canCreate) {
      void fetchClients()
        .then(list => setClients(list.filter(c => c.kycStatus === 'valide')))
        .catch(() => setClients([]));
    }
    if (canExecute) {
      void fetchCashRegisters()
        .then(list => {
          const open = list.filter(r => r.status === 'ouverte');
          setRegisters(open);
          setRegisterId(open[0]?.id ?? '');
        })
        .catch(() => setRegisters([]));
    }
  }, [tontineId, canCreate, canExecute, applyDetail]);

  const run = async (action: () => Promise<string | void>) => {
    if (!tontineId) return;
    setBusy(true);
    setError(null);
    try {
      const msg = await action();
      if (msg) setNotice(msg);
      await reload(tontineId);
      onChanged();
    } catch (err) {
      setError(errMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const session = detail?.sessions.find(s => s.sessionNo === sessionNo) ?? null;
  const contribBySession = useMemo(() => {
    const map = new Map<string, NonNullable<typeof detail>['contributions'][number]>();
    for (const c of detail?.contributions ?? []) map.set(`${c.sessionId}:${c.memberId}`, c);
    return map;
  }, [detail]);

  const t = detail?.tontine;
  const members = detail?.members ?? [];
  const cycleStarted = (detail?.sessions ?? []).some(s => s.status === 'cloturee');
  const allLevied =
    (detail?.sessions.length ?? 0) > 0 && detail?.sessions.every(s => s.status === 'cloturee');
  const closed = t?.status === 'cloture';
  const memberIds = new Set(members.map(m => m.clientId));
  const registerOptions = registers.map(r => ({ label: r.name, value: r.id }));
  const beneficiary = session ? members.find(m => m.rotationOrder === session.sessionNo) : null;
  const memberName = (m: { lastName: string; firstName: string }) => `${m.lastName} ${m.firstName}`;
  const sessionsLevied = (detail?.sessions ?? []).filter(s => s.status === 'cloturee').length;
  const lateCount = (detail?.contributions ?? []).filter(c => c.late).length;
  const nextSession =
    [...(detail?.sessions ?? [])]
      .filter(s => s.status !== 'cloturee')
      .sort((a, b) => a.sessionNo - b.sessionNo)[0] ?? null;
  const nextBeneficiary = nextSession
    ? (members.find(m => m.rotationOrder === nextSession.sessionNo) ?? null)
    : null;

  const alerts = (
    <>
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
    </>
  );

  const canClose = canExecute && allLevied && !closed;

  return (
    <RecordPanel
      open={tontineId !== null}
      onClose={onClose}
      title={t ? t.name : 'Tontine'}
      subtitle={
        t
          ? `${fcfa(t.contribution)} · ${t.periodicity} · ${t.cycleLength} sessions · ${
              closed ? 'cycle clôturé' : 'cycle en cours'
            }`
          : undefined
      }
      tabs={[
        {
          id: 'apercu',
          label: 'Aperçu',
          content: !detail ? (
            <p className="text-muted text-sm">{error ?? 'Chargement…'}</p>
          ) : (
            <div className="space-y-6">
              <StatStrip
                ariaLabel="Indicateurs de la tontine"
                items={[
                  {
                    label: 'Levées faites',
                    value: `${sessionsLevied} / ${detail.sessions.length || (t?.cycleLength ?? 0)}`,
                    hint: allLevied ? 'toutes levées' : 'sessions closes',
                  },
                  {
                    label: 'Pot par levée',
                    value: millions(Number(t?.contribution ?? 0) * members.length),
                    unit: 'M FCFA',
                    hint: 'cotisation × membres',
                  },
                  {
                    label: 'Versé à ce jour',
                    value: millions(sessionsLevied * Number(t?.contribution ?? 0) * members.length),
                    unit: 'M FCFA',
                    hint: 'pots des levées closes',
                  },
                  {
                    label: 'Retards',
                    value: String(lateCount),
                    tone: lateCount > 0 ? 'alert' : 'default',
                    hint: 'cotisations payées en retard',
                  },
                ]}
              />
              <dl>
                <FactRow label="Cotisation par session">{t ? fcfa(t.contribution) : '—'}</FactRow>
                <FactRow label="Périodicité">{t?.periodicity ?? '—'}</FactRow>
                <FactRow label="Membres">{`${members.length} / ${t?.cycleLength ?? '—'}`}</FactRow>
                <FactRow label="Pénalité de retard">{t ? fcfa(t.penaltyAmount) : '—'}</FactRow>
                <FactRow label="Délai de grâce">{t ? `${t.graceDays} j` : '—'}</FactRow>
                <FactRow label="Prochaine session">
                  {nextSession
                    ? `Session ${nextSession.sessionNo} · ${fmtDate(nextSession.date)}`
                    : closed
                      ? '—'
                      : 'Non planifiée'}
                </FactRow>
                <FactRow label="Bénéficiaire suivant">
                  {nextBeneficiary ? memberName(nextBeneficiary) : '—'}
                </FactRow>
                <FactRow label="Cycle">{closed ? 'Clôturé' : 'En cours'}</FactRow>
              </dl>
            </div>
          ),
        },
        {
          id: 'membres',
          label: 'Membres',
          content: (
            <div className="space-y-5">
              {alerts}
              {!detail ? <p className="text-muted text-sm">Chargement…</p> : null}
              {detail ? (
                <>
                  {' '}
                  <section aria-labelledby="ton-membres" className="space-y-2">
                    <h3 id="ton-membres" className="text-ink text-sm font-semibold">
                      Membres ({members.length}/{t?.cycleLength})
                    </h3>
                    {members.length === 0 ? (
                      <p className="text-muted text-sm">Aucun membre : ajoutez les tontiniers.</p>
                    ) : (
                      <ul className="divide-hairline border-hairline divide-y rounded-xl border">
                        {members.map(m => (
                          <li key={m.id} className="flex items-center justify-between px-3 py-2">
                            <span className="text-ink text-sm font-medium">{memberName(m)}</span>
                            <span className="text-muted text-xs">Rang {m.rotationOrder}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {canCreate &&
                    !closed &&
                    !cycleStarted &&
                    members.length < (t?.cycleLength ?? 0) ? (
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="flex-1">
                          <Select
                            label="Ajouter un membre (KYC validé)"
                            value={clientId}
                            onChange={e => setClientId(e.target.value)}
                            placeholder="Choisir un client"
                            options={clients
                              .filter(c => !memberIds.has(c.id))
                              .map(c => ({
                                label: `${c.lastName ?? ''} ${c.firstName ?? ''}`.trim() || c.id,
                                value: c.id,
                              }))}
                          />
                        </div>
                        <Button
                          disabled={!clientId || busy}
                          onClick={() =>
                            void run(async () => {
                              await addTontineMemberApi(tontineId as string, clientId);
                              setClientId('');
                              return 'Membre ajouté.';
                            })
                          }
                        >
                          Ajouter
                        </Button>
                      </div>
                    ) : null}
                  </section>
                </>
              ) : null}
            </div>
          ),
        },
        {
          id: 'sessions',
          label: 'Sessions',
          content: (
            <div className="space-y-5">
              {alerts}
              {!detail ? <p className="text-muted text-sm">Chargement…</p> : null}
              {detail && detail.sessions.length === 0 ? (
                <p className="text-muted text-sm">
                  Aucune session planifiée. Le calendrier se définit dans l’onglet Gérer.
                </p>
              ) : null}
              {detail && detail.sessions.length > 0 ? (
                <>
                  {' '}
                  <section aria-labelledby="ton-sessions" className="space-y-3">
                    <h3 id="ton-sessions" className="text-ink text-sm font-semibold">
                      Sessions et cotisations
                    </h3>
                    <Select
                      label="Session"
                      value={String(sessionNo ?? '')}
                      onChange={e => setSessionNo(Number(e.target.value))}
                      options={detail.sessions.map(s => ({
                        label: `Session ${s.sessionNo} — ${fmtDate(s.date)} — ${
                          s.status === 'cloturee' ? 'levée' : 'ouverte'
                        }`,
                        value: String(s.sessionNo),
                      }))}
                    />
                    {session ? (
                      <>
                        <p className="text-muted text-xs">
                          Bénéficiaire :{' '}
                          <span className="text-ink font-medium">
                            {beneficiary ? memberName(beneficiary) : 'non désigné'}
                          </span>
                          {session.status === 'cloturee'
                            ? ` · pot versé ${fcfa(session.potAmount)}`
                            : ''}
                        </p>
                        <ul className="divide-hairline border-hairline divide-y rounded-xl border">
                          {members.map(m => {
                            const c = contribBySession.get(`${session.id}:${m.id}`);
                            const state = paymentState(c, session.date, t?.graceDays ?? 0);
                            const meta = STATE_META[state];
                            const canAct =
                              canExecute &&
                              !closed &&
                              session.status !== 'cloturee' &&
                              c?.status !== 'payee';
                            return (
                              <li key={m.id} className="space-y-2 px-3 py-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-ink text-sm font-medium">
                                    {memberName(m)}
                                  </span>
                                  <span className="flex items-center gap-2">
                                    {c?.status === 'payee' ? (
                                      <span className="text-muted tabular text-xs">
                                        {fcfa(c.amount)}
                                      </span>
                                    ) : null}
                                    <Badge tone={meta.tone}>{meta.label}</Badge>
                                  </span>
                                </div>
                                {c?.defaultReason ? (
                                  <p className="text-muted text-xs">Motif : {c.defaultReason}</p>
                                ) : null}
                                {canAct ? (
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      disabled={busy || !registerId}
                                      onClick={() =>
                                        void run(async () => {
                                          const r = await contributeTontineApi(
                                            tontineId as string,
                                            {
                                              memberId: m.id,
                                              registerId,
                                              sessionNo: session.sessionNo,
                                            }
                                          );
                                          return `Cotisation encaissée : ${fcfa(r.amount)}${
                                            r.late ? ' (pénalité de retard incluse)' : ''
                                          }.`;
                                        })
                                      }
                                    >
                                      Encaisser
                                    </Button>
                                    {!c ? (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        disabled={busy}
                                        onClick={() => {
                                          setDefaultFor(defaultFor === m.id ? null : m.id);
                                          setReason('');
                                        }}
                                      >
                                        Déclarer un défaut
                                      </Button>
                                    ) : null}
                                  </div>
                                ) : null}
                                {defaultFor === m.id ? (
                                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                                    <div className="flex-1">
                                      <Input
                                        label="Motif du défaut"
                                        value={reason}
                                        onChange={e => setReason(e.target.value)}
                                      />
                                    </div>
                                    <Button
                                      size="sm"
                                      disabled={!reason.trim() || busy}
                                      onClick={() =>
                                        void run(async () => {
                                          await recordTontineDefaultApi(
                                            tontineId as string,
                                            session.sessionNo,
                                            { memberId: m.id, reason }
                                          );
                                          setDefaultFor(null);
                                          return 'Défaut enregistré.';
                                        })
                                      }
                                    >
                                      Enregistrer
                                    </Button>
                                  </div>
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                        {canExecute && !closed && session.status !== 'cloturee' ? (
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                            <div className="flex-1">
                              <Select
                                label="Caisse du guichet (ouverte)"
                                value={registerId}
                                onChange={e => setRegisterId(e.target.value)}
                                placeholder={
                                  registerOptions.length === 0 ? 'Aucune caisse ouverte' : undefined
                                }
                                options={registerOptions}
                              />
                            </div>
                            <Button
                              disabled={busy || !registerId}
                              onClick={() =>
                                void run(async () => {
                                  const r = await levyTontineApi(
                                    tontineId as string,
                                    session.sessionNo,
                                    { registerId }
                                  );
                                  return `Levée effectuée : ${fcfa(r.pot)} versés au bénéficiaire.`;
                                })
                              }
                            >
                              Lever la session
                            </Button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </section>
                </>
              ) : null}
            </div>
          ),
        },
        {
          id: 'calendrier',
          label: 'Calendrier',
          content: !detail ? (
            <p className="text-muted text-sm">{error ?? 'Chargement…'}</p>
          ) : (
            <TontineSessionsCalendar
              sessions={detail.sessions}
              beneficiaryOf={n => {
                const m = members.find(x => x.rotationOrder === n);
                return m ? memberName(m) : null;
              }}
              contribution={Number(t?.contribution ?? 0)}
              memberCount={members.length}
            />
          ),
        },
        {
          id: 'gerer',
          label: 'Gérer',
          content: (
            <div className="space-y-8">
              {alerts}
              {detail && detail.sessions.length === 0 && canCreate && !closed ? (
                <div className="space-y-2">
                  {' '}
                  <section className="space-y-2">
                    <h3 className="text-ink text-sm font-semibold">Calendrier</h3>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <Input
                          label="Date de la première session"
                          type="date"
                          value={startDate}
                          onChange={e => setStartDate(e.target.value)}
                        />
                      </div>
                      <Button
                        disabled={members.length < 2 || busy}
                        onClick={() =>
                          void run(async () => {
                            await planTontineSessionsApi(tontineId as string, startDate);
                            return 'Sessions planifiées.';
                          })
                        }
                      >
                        Planifier les sessions
                      </Button>
                    </div>
                    {members.length < 2 ? (
                      <p className="text-muted text-xs">Au moins 2 membres sont requis.</p>
                    ) : null}
                  </section>
                </div>
              ) : null}
              <ActionGroup
                title="Cycle"
                empty={
                  closed
                    ? 'Ce cycle est clôturé.'
                    : 'Le cycle se clôture une fois toutes les sessions levées.'
                }
                items={
                  canClose
                    ? [
                        {
                          label: 'Clôturer le cycle',
                          description: 'Toutes les sessions sont levées. Action définitive.',
                          tone: 'danger',
                          disabled: busy,
                          onClick: () =>
                            void run(async () => {
                              await closeTontineCycleApi(tontineId as string);
                              return 'Cycle clôturé.';
                            }),
                        },
                      ]
                    : []
                }
              />
            </div>
          ),
        },
      ]}
    />
  );
}
