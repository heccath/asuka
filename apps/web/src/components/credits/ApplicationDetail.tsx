'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import { fetchCashRegisters, type ApiCashRegister } from '../../lib/cash';
import {
  cancelApplicationApi,
  decideApplicationApi,
  disburseContractApi,
  evaluateApplicationApi,
  fetchApplicationDetail,
  grantApplicationApi,
  registerGuaranteeApi,
  requestOtpApi,
  respondComplementsApi,
  submitDraftApi,
  voteApplicationApi,
  type ApplicationDetail as Detail,
  type GuaranteeType,
} from '../../lib/credits';
import { fetchTenantUsers, type ApiTenantUser } from '../../lib/utilisateurs';
import { useSession } from '../auth/AuthGate';
import { Badge, Button, Card, Input, LoadingPanel, Modal, SearchableSelect } from '../ui';

import { ApplicationTimeline } from './ApplicationTimeline';
import {
  CHANNEL_LABEL,
  DECISION_LABEL,
  GUARANTEE_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  fmt,
  fmtDate,
} from './format';

type ActionKind =
  'evaluate' | 'vote' | 'decide' | 'guarantee' | 'complements' | 'cancel' | 'grant' | 'disburse';

const ACTION_TITLE: Record<ActionKind, string> = {
  evaluate: 'Évaluer le dossier',
  vote: 'Voter en comité',
  decide: 'Décision finale',
  guarantee: 'Déclarer une garantie',
  complements: 'Répondre aux compléments',
  cancel: 'Annuler la demande',
  grant: 'Octroyer le crédit',
  disburse: 'Décaisser le crédit',
};

const textareaClass =
  'border-hairline bg-surface text-ink placeholder:text-faint focus:ring-accent focus:border-accent min-h-20 w-full rounded-xl border p-3 text-sm focus:ring-2 focus:outline-none';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-elevated rounded-xl px-3 py-2">
      <p className="text-muted text-xs">{label}</p>
      <div className="text-ink text-sm font-semibold">{children}</div>
    </div>
  );
}

/** Détail d'une demande de crédit : frise, évaluation, votes, décision, octroi,
 *  décaissement, garanties — et les actions du circuit, masquées selon le statut
 *  de la demande ET les permissions de l'utilisateur. */
export function ApplicationDetail({
  id,
  onBack,
  onChanged,
  onOpenContract,
}: {
  id: string;
  onBack: () => void;
  onChanged?: () => void;
  onOpenContract?: (contractId: string) => void;
}) {
  const { permissions } = useSession();
  const can = (module: string, action: string): boolean =>
    permissions.some(p => p.module === module && p.action === action);

  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [action, setAction] = useState<ActionKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [users, setUsers] = useState<ApiTenantUser[]>([]);
  const [registers, setRegisters] = useState<ApiCashRegister[]>([]);

  const load = useCallback(async (): Promise<void> => {
    try {
      setDetail(await fetchApplicationDetail(id));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Impossible de charger la demande.');
    }
  }, [id]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const set = (k: string) => (e: { target: { value: string } }) =>
    setF(prev => ({ ...prev, [k]: e.target.value }));

  const open = async (kind: ActionKind): Promise<void> => {
    setF(
      kind === 'evaluate'
        ? { recommendation: 'reserve' }
        : kind === 'vote'
          ? { vote: 'pour' }
          : kind === 'decide'
            ? { decision: 'approuvee' }
            : kind === 'guarantee'
              ? { type: 'caution' }
              : kind === 'disburse'
                ? { channel: 'mobile_money' }
                : {}
    );
    setFormError(null);
    setAction(kind);
    try {
      if (kind === 'decide' && users.length === 0) setUsers(await fetchTenantUsers());
      if (kind === 'disburse' && registers.length === 0) setRegisters(await fetchCashRegisters());
    } catch {
      // listes facultatives : le serveur validera la saisie
    }
  };

  const sendOtp = async (purpose: string): Promise<void> => {
    try {
      await requestOtpApi(purpose);
      setFormError(null);
      setNotice('Code envoyé. Il expire dans quelques minutes.');
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Envoi du code impossible.');
    }
  };

  const num = (k: string): number => Number((f[k] ?? '').replace(/\s/g, ''));

  const submitAction = async (): Promise<void> => {
    if (!detail || !action) return;
    setBusy(true);
    setFormError(null);
    try {
      switch (action) {
        case 'evaluate':
          if (
            !Number.isFinite(num('income')) ||
            !f.income ||
            !Number.isFinite(num('expenses')) ||
            f.expenses === undefined ||
            f.expenses === ''
          ) {
            throw new Error('Renseignez les revenus et les charges mensuels.');
          }
          await evaluateApplicationApi(id, {
            monthlyIncome: num('income'),
            monthlyExpenses: num('expenses'),
            recommendation: f.recommendation as 'favorable' | 'reserve' | 'defavorable',
            justification: f.justification || undefined,
          });
          break;
        case 'vote':
          await voteApplicationApi(
            id,
            f.vote as 'pour' | 'contre' | 'abstention',
            f.comment || undefined
          );
          break;
        case 'decide':
          if (!f.approvedBy)
            throw new Error('Choisissez la seconde personne de la double validation.');
          if (!f.otpCode) throw new Error('Saisissez le code reçu par cette personne.');
          if (f.decision === 'complements' && !f.comment) {
            throw new Error('Indiquez les compléments attendus.');
          }
          await decideApplicationApi(id, {
            decision: f.decision as 'approuvee' | 'refusee' | 'complements',
            approvedBy: f.approvedBy,
            otpCode: f.otpCode,
            comment: f.comment || undefined,
          });
          break;
        case 'guarantee':
          if (
            !Number.isFinite(num('valuation')) ||
            f.valuation === undefined ||
            f.valuation === ''
          ) {
            throw new Error('Indiquez la valeur de la garantie.');
          }
          await registerGuaranteeApi({
            applicationId: detail.contract ? undefined : id,
            contractId: detail.contract?.id,
            type: f.type as GuaranteeType,
            description: f.description || undefined,
            valuation: num('valuation'),
          });
          break;
        case 'complements':
          if (!f.comment && !f.pieces) throw new Error('Ajoutez un commentaire ou des pièces.');
          await respondComplementsApi(id, {
            comment: f.comment || undefined,
            pieces: (f.pieces ?? '')
              .split('\n')
              .map(s => s.trim())
              .filter(Boolean)
              .map(name => ({ name })),
          });
          break;
        case 'cancel':
          if (!f.reason || f.reason.trim().length < 3)
            throw new Error("Le motif d'annulation est obligatoire.");
          await cancelApplicationApi(id, f.reason.trim());
          break;
        case 'grant':
          await grantApplicationApi(id, { contractNo: f.contractNo || undefined });
          break;
        case 'disburse':
          if (!detail.contract) throw new Error('Aucun contrat à décaisser.');
          if (!f.otpCode) throw new Error('Saisissez votre code de décaissement.');
          if (f.channel === 'guichet' && !f.registerId) throw new Error('Choisissez la caisse.');
          await disburseContractApi(detail.contract.id, {
            channel: f.channel as 'guichet' | 'mobile_money',
            otpCode: f.otpCode,
            registerId: f.registerId || undefined,
          });
          break;
      }
      setAction(null);
      setNotice(`${ACTION_TITLE[action]} : enregistré.`);
      await load();
      onChanged?.();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Action impossible.');
    } finally {
      setBusy(false);
    }
  };

  const submitDraft = async (): Promise<void> => {
    setBusy(true);
    try {
      await submitDraftApi(id);
      setNotice('Demande soumise.');
      setError(null);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Soumission impossible.');
    } finally {
      setBusy(false);
    }
  };

  if (!detail) {
    return (
      <div className="space-y-4">
        <Button variant="secondary" size="sm" onClick={onBack}>
          Retour à la liste
        </Button>
        {error ? (
          <p
            role="alert"
            className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : (
          <LoadingPanel />
        )}
      </div>
    );
  }

  const a = detail.application;
  const av = detail.available;
  const latestEval = detail.evaluations[0];
  const decider = can('credits', 'decider');
  const octroyer = can('credits', 'octroyer');
  const creer = can('credits', 'creer');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Button variant="ghost" size="sm" onClick={onBack}>
            ← Retour à la liste
          </Button>
          <h2 className="font-display text-ink mt-1 flex flex-wrap items-center gap-3 text-2xl font-semibold">
            {a.client.name ?? 'Client'}
            <Badge tone={STATUS_TONE[a.status] ?? 'neutral'}>
              {STATUS_LABEL[a.status] ?? a.status}
            </Badge>
          </h2>
          <p className="text-muted text-sm">
            {a.product.name} · {fmt(a.amount)} sur {a.duration} mois
            {a.group ? ` · Groupe ${a.group.name}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {av.submit && creer ? (
            <Button size="sm" isLoading={busy} onClick={() => void submitDraft()}>
              Soumettre la demande
            </Button>
          ) : null}
          {av.evaluate && can('credits', 'evaluer') ? (
            <Button size="sm" onClick={() => void open('evaluate')}>
              {a.status === 'soumise' ? 'Évaluer' : 'Réévaluer'}
            </Button>
          ) : null}
          {av.vote && decider ? (
            <Button size="sm" variant="secondary" onClick={() => void open('vote')}>
              Voter
            </Button>
          ) : null}
          {av.decide && decider ? (
            <Button size="sm" onClick={() => void open('decide')}>
              Décider
            </Button>
          ) : null}
          {av.respondComplements && creer ? (
            <Button size="sm" onClick={() => void open('complements')}>
              Fournir les compléments
            </Button>
          ) : null}
          {av.grant && octroyer ? (
            <Button size="sm" onClick={() => void open('grant')}>
              Octroyer
            </Button>
          ) : null}
          {av.disburse && octroyer ? (
            <Button size="sm" onClick={() => void open('disburse')}>
              Décaisser
            </Button>
          ) : null}
          {av.addGuarantee && (octroyer || can('credits', 'evaluer')) ? (
            <Button size="sm" variant="secondary" onClick={() => void open('guarantee')}>
              Ajouter une garantie
            </Button>
          ) : null}
          {av.cancel && creer ? (
            <Button size="sm" variant="danger-soft" onClick={() => void open('cancel')}>
              Annuler la demande
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      {a.status === 'annulee' && a.cancelledReason ? (
        <p className="bg-subtle text-ink rounded-xl px-3 py-2 text-sm">
          Annulée le {fmtDate(a.cancelledAt)} — motif : {a.cancelledReason}
        </p>
      ) : null}
      {a.status === 'complements' ? (
        <p className="bg-warning-bg text-warning rounded-xl px-3 py-2 text-sm font-medium">
          Des compléments sont demandés (voir l&apos;historique). Fournissez-les pour relancer
          l&apos;évaluation.
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Dossier">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Montant demandé">{fmt(a.amount)}</Field>
              <Field label="Durée">{a.duration} mois</Field>
              <Field label="Déposée le">{fmtDate(a.submittedAt)}</Field>
              <Field label="Client">{a.client.name ?? '—'}</Field>
              <Field label="KYC">
                {a.client.kycStatus === 'valide' ? 'Validé' : a.client.kycStatus}
              </Field>
              <Field label="Produit">{a.product.code}</Field>
            </div>
            {a.product.guaranteeRequired ? (
              <p className="text-muted mt-3 text-sm">
                Ce produit exige une garantie avant la décision.
              </p>
            ) : null}
          </Card>

          <Card
            title="Évaluation"
            subtitle={latestEval ? `Version ${latestEval.version}` : undefined}
          >
            {latestEval ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Revenus mensuels">{fmt(latestEval.monthlyIncome)}</Field>
                  <Field label="Charges mensuelles">{fmt(latestEval.monthlyExpenses)}</Field>
                  <Field label="Revenu net disponible">{fmt(latestEval.rnd)}</Field>
                  <Field label="Capacité mensuelle">{fmt(latestEval.capacity)}</Field>
                </div>
                <p className="text-sm">
                  Endettement{' '}
                  {(latestEval.debtRatio * 100).toLocaleString('fr-FR', {
                    maximumFractionDigits: 1,
                  })}{' '}
                  % · avis <strong>{latestEval.recommendation}</strong> (indicatif — la décision
                  reste humaine)
                  {latestEval.evaluatorName ? ` · ${latestEval.evaluatorName}` : ''}
                </p>
                {latestEval.justification ? (
                  <p className="text-muted text-sm italic">« {latestEval.justification} »</p>
                ) : null}
              </div>
            ) : (
              <p className="text-muted text-sm">Dossier pas encore évalué.</p>
            )}
          </Card>

          <Card
            title="Comité"
            subtitle={`${detail.votes.tally.pour} pour · ${detail.votes.tally.contre} contre · ${detail.votes.tally.abstention} abstention`}
          >
            {detail.votes.items.length === 0 ? (
              <p className="text-muted text-sm">Aucun vote enregistré.</p>
            ) : (
              <ul className="divide-hairline divide-y text-sm">
                {detail.votes.items.map(v => (
                  <li key={v.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {v.voterName ?? 'Membre'} — <strong>{v.vote}</strong>
                      {v.comment ? <span className="text-muted"> · {v.comment}</span> : null}
                    </span>
                    <span className="text-muted">{fmtDate(v.votedAt)}</span>
                  </li>
                ))}
              </ul>
            )}
            {detail.decisions.length > 0 ? (
              <div className="border-hairline mt-3 border-t pt-3 text-sm">
                {detail.decisions.map(d => (
                  <p key={d.id}>
                    <strong>{DECISION_LABEL[d.decision] ?? d.decision}</strong> le{' '}
                    {fmtDate(d.decidedAt)} par {d.decidedByName ?? 'décideur'}, validée par{' '}
                    {d.approvedByName ?? 'seconde personne'}.
                  </p>
                ))}
              </div>
            ) : null}
          </Card>

          <Card title="Garanties" subtitle={`${detail.guarantees.length} déclarée(s)`}>
            {detail.guarantees.length === 0 ? (
              <p className="text-muted text-sm">Aucune garantie déclarée.</p>
            ) : (
              <ul className="divide-hairline divide-y text-sm">
                {detail.guarantees.map(g => (
                  <li key={g.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {GUARANTEE_LABEL[g.type] ?? g.type}
                      {g.description ? (
                        <span className="text-muted"> · {g.description}</span>
                      ) : null}
                    </span>
                    <span className="tabular font-medium">{fmt(g.valuation)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {detail.contract ? (
            <Card title="Contrat et décaissement" subtitle={detail.contract.contractNo}>
              <div className="space-y-3 text-sm">
                <p>
                  Contrat <strong>{detail.contract.contractNo}</strong> de{' '}
                  {fmt(detail.contract.amount)}, octroyé le {fmtDate(detail.contract.issuedAt)},
                  échéance finale {fmtDate(detail.contract.maturityDate)}.
                </p>
                {detail.contract.disbursements.length === 0 ? (
                  <p className="text-muted">Pas encore décaissé.</p>
                ) : (
                  <ul className="divide-hairline divide-y">
                    {detail.contract.disbursements.map(d => (
                      <li key={d.id} className="flex flex-wrap justify-between gap-2 py-2">
                        <span>
                          {CHANNEL_LABEL[d.channel] ?? d.channel} —{' '}
                          {d.status === 'execute' ? 'exécuté' : 'en attente'}
                          <span className="text-muted">
                            {' '}
                            · frais {fmt(d.feesTotal + d.insurancePremium)}
                          </span>
                        </span>
                        <span className="tabular font-medium">{fmt(d.netAmount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {onOpenContract ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onOpenContract(detail.contract?.id ?? '')}
                  >
                    Voir le tableau d&apos;amortissement
                  </Button>
                ) : null}
              </div>
            </Card>
          ) : null}
        </div>

        <Card title="Historique">
          <ApplicationTimeline events={detail.events} />
        </Card>
      </div>

      <Modal
        open={action !== null}
        onClose={() => setAction(null)}
        title={action ? ACTION_TITLE[action] : ''}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>
              Fermer
            </Button>
            <Button
              variant={action === 'cancel' ? 'danger' : 'primary'}
              isLoading={busy}
              disabled={busy}
              onClick={() => void submitAction()}
            >
              Confirmer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {formError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {formError}
            </p>
          ) : null}
          {action === 'evaluate' ? (
            <>
              <Input
                label="Revenus mensuels"
                type="number"
                min={0}
                prefix="FCFA"
                value={f.income ?? ''}
                onChange={set('income')}
              />
              <Input
                label="Charges mensuelles"
                type="number"
                min={0}
                prefix="FCFA"
                value={f.expenses ?? ''}
                onChange={set('expenses')}
              />
              <SearchableSelect
                label="Avis"
                value={f.recommendation ?? 'reserve'}
                onChange={set('recommendation')}
                options={[
                  { value: 'favorable', label: 'Favorable' },
                  { value: 'reserve', label: 'Réservé' },
                  { value: 'defavorable', label: 'Défavorable' },
                ]}
              />
              <label className="text-ink block text-sm font-medium">
                Justification
                <textarea
                  className={`${textareaClass} mt-1.5`}
                  value={f.justification ?? ''}
                  onChange={set('justification')}
                />
              </label>
            </>
          ) : null}
          {action === 'vote' ? (
            <>
              <SearchableSelect
                label="Votre vote"
                value={f.vote ?? 'pour'}
                onChange={set('vote')}
                options={[
                  { value: 'pour', label: 'Pour' },
                  { value: 'contre', label: 'Contre' },
                  { value: 'abstention', label: 'Abstention' },
                ]}
              />
              <label className="text-ink block text-sm font-medium">
                Commentaire
                <textarea
                  className={`${textareaClass} mt-1.5`}
                  value={f.comment ?? ''}
                  onChange={set('comment')}
                />
              </label>
            </>
          ) : null}
          {action === 'decide' ? (
            <>
              <SearchableSelect
                label="Décision"
                value={f.decision ?? 'approuvee'}
                onChange={set('decision')}
                options={[
                  { value: 'approuvee', label: 'Approuver' },
                  { value: 'refusee', label: 'Refuser' },
                  { value: 'complements', label: 'Demander des compléments' },
                ]}
              />
              <SearchableSelect
                label="Seconde personne (double validation)"
                value={f.approvedBy ?? ''}
                onChange={set('approvedBy')}
                placeholder="Choisir un utilisateur"
                hint="Distincte de vous. Elle demande son code depuis sa session et vous le communique."
                options={users.map(u => ({
                  value: u.id,
                  label: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() || u.email || u.id,
                }))}
              />
              <Input
                label="Code de la seconde personne"
                inputMode="numeric"
                value={f.otpCode ?? ''}
                onChange={set('otpCode')}
              />
              <label className="text-ink block text-sm font-medium">
                Commentaire {f.decision === 'complements' ? '(compléments attendus)' : ''}
                <textarea
                  className={`${textareaClass} mt-1.5`}
                  value={f.comment ?? ''}
                  onChange={set('comment')}
                />
              </label>
            </>
          ) : null}
          {action === 'guarantee' ? (
            <>
              <SearchableSelect
                label="Type"
                value={f.type ?? 'caution'}
                onChange={set('type')}
                options={Object.entries(GUARANTEE_LABEL).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
              <Input
                label="Description"
                value={f.description ?? ''}
                onChange={set('description')}
              />
              <Input
                label="Valeur estimée"
                type="number"
                min={0}
                prefix="FCFA"
                value={f.valuation ?? ''}
                onChange={set('valuation')}
              />
            </>
          ) : null}
          {action === 'complements' ? (
            <>
              <label className="text-ink block text-sm font-medium">
                Commentaire
                <textarea
                  className={`${textareaClass} mt-1.5`}
                  value={f.comment ?? ''}
                  onChange={set('comment')}
                />
              </label>
              <label className="text-ink block text-sm font-medium">
                Pièces fournies (une par ligne)
                <textarea
                  className={`${textareaClass} mt-1.5`}
                  value={f.pieces ?? ''}
                  onChange={set('pieces')}
                />
              </label>
            </>
          ) : null}
          {action === 'cancel' ? (
            <label className="text-ink block text-sm font-medium">
              Motif de l&apos;annulation
              <textarea
                className={`${textareaClass} mt-1.5`}
                value={f.reason ?? ''}
                onChange={set('reason')}
              />
            </label>
          ) : null}
          {action === 'grant' ? (
            <>
              <p className="text-muted text-sm">
                Crée le contrat et son échéancier. Les garanties déclarées sont rattachées au
                contrat.
              </p>
              <Input
                label="N° de contrat (facultatif)"
                value={f.contractNo ?? ''}
                onChange={set('contractNo')}
              />
            </>
          ) : null}
          {action === 'disburse' ? (
            <>
              <SearchableSelect
                label="Canal"
                value={f.channel ?? 'mobile_money'}
                onChange={set('channel')}
                options={[
                  { value: 'mobile_money', label: 'Mobile money' },
                  { value: 'guichet', label: 'Guichet' },
                ]}
              />
              {f.channel === 'guichet' ? (
                <SearchableSelect
                  label="Caisse"
                  value={f.registerId ?? ''}
                  onChange={set('registerId')}
                  placeholder="Choisir une caisse"
                  options={registers.map(r => ({ value: r.id, label: r.name }))}
                />
              ) : null}
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Votre code de décaissement"
                    inputMode="numeric"
                    value={f.otpCode ?? ''}
                    onChange={set('otpCode')}
                  />
                </div>
                <Button variant="secondary" onClick={() => void sendOtp('decaissement')}>
                  Envoyer le code
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
