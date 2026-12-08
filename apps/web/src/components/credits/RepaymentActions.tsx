'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import { fetchCashRegisters, type ApiCashRegister } from '../../lib/cash';
import { fetchContracts, type ApiContract } from '../../lib/credits';
import {
  partialEarlyRepaymentApi,
  quoteEarlyRepaymentApi,
  recordRepaymentApi,
  requestMoratoriumApi,
  requestReschedulingApi,
  type EarlyRepaymentQuote,
  type RepaymentChannel,
} from '../../lib/repayments';
import { useSession } from '../auth/AuthGate';
import { Button, Card, Input, SearchableSelect } from '../ui';

import { CHANNEL_LABEL, fmt } from './format';

type Op = 'encaisser' | 'anticiper' | 'moratoire' | 'reechelonner';

const OP_LABEL: Record<Op, string> = {
  encaisser: 'Encaisser un paiement',
  anticiper: 'Remboursement anticipé',
  moratoire: 'Moratoire',
  reechelonner: 'Rééchelonnement',
};

/** Opérations sur un contrat : encaisser, anticiper (avec devis), moratoire,
 *  rééchelonnement. Chaque opération n'apparaît que si l'utilisateur a la permission. */
export function RepaymentActions({ onDone }: { onDone: () => void }) {
  const { permissions } = useSession();
  const can = (m: string, a: string): boolean =>
    permissions.some(p => p.module === m && p.action === a);
  const ops: Op[] = [
    ...(can('caisse', 'encaisser') ? (['encaisser'] as const) : []),
    ...(can('credits', 'octroyer') ? (['anticiper', 'moratoire'] as const) : []),
    ...(can('credits', 'decider') ? (['reechelonner'] as const) : []),
  ];

  const [contracts, setContracts] = useState<ApiContract[]>([]);
  const [registers, setRegisters] = useState<ApiCashRegister[]>([]);
  const [op, setOp] = useState<Op | null>(null);
  const [contractId, setContractId] = useState('');
  const [f, setF] = useState<Record<string, string>>({ channel: 'mobile_money' });
  const [quote, setQuote] = useState<EarlyRepaymentQuote | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetchContracts()
      .then(r =>
        setContracts(r.contracts.filter(c => c.status === 'actif' || c.status === 'impaye'))
      )
      .catch(() => undefined);
    fetchCashRegisters()
      .then(setRegisters)
      .catch(() => undefined);
  }, []);

  if (ops.length === 0) return null;
  const set = (k: string) => (e: { target: { value: string } }) =>
    setF(p => ({ ...p, [k]: e.target.value }));

  const run = async (fn: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await fn());
      onDone();
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Opération impossible.'
      );
    } finally {
      setBusy(false);
    }
  };

  const amount = Number((f.amount ?? '').replace(/\s/g, ''));
  const channel = (f.channel ?? 'mobile_money') as RepaymentChannel;

  const getQuote = (): Promise<void> =>
    run(async () => {
      const q = await quoteEarlyRepaymentApi(contractId);
      setQuote(q);
      return `Solde anticipé : capital ${fmt(q.capitalOutstanding)} + intérêts ${fmt(q.interestToDate)} = ${fmt(q.totalDue)}.`;
    });

  const submit = (): Promise<void> =>
    run(async () => {
      if (!contractId) throw new Error('Choisissez le contrat.');
      if (op === 'encaisser' || op === 'anticiper') {
        if (!Number.isFinite(amount) || amount <= 0) throw new Error('Montant invalide.');
        if (channel === 'guichet' && !f.registerId) throw new Error('Choisissez la caisse.');
      }
      if (op === 'encaisser') {
        const r = await recordRepaymentApi({
          contractId,
          amount,
          channel,
          registerId: f.registerId || undefined,
        });
        return `Encaissé : ${r.allocated.length} échéance(s) imputée(s)${r.excess > 0 ? `, trop-perçu ${fmt(r.excess)}` : ''}.`;
      }
      if (op === 'anticiper') {
        await partialEarlyRepaymentApi(contractId, {
          amount,
          channel: channel === 'hors_ligne' ? 'guichet' : channel,
          registerId: f.registerId || undefined,
        });
        return 'Anticipation partielle enregistrée : les échéances à venir sont réduites.';
      }
      if (op === 'moratoire') {
        await requestMoratoriumApi(contractId, {
          months: Number(f.months),
          reason: f.reason ?? '',
        });
        return `Moratoire accordé : les ${f.months} prochaine(s) échéance(s) sont suspendues.`;
      }
      const r = await requestReschedulingApi(contractId, {
        downPayment: Number(f.downPayment || 0),
        months: Number(f.months),
      });
      return `Rééchelonnement demandé (${r.status}) : en attente d'approbation.`;
    });

  return (
    <Card
      title="Opérations sur un contrat"
      subtitle="Encaisser, anticiper, suspendre ou rééchelonner"
    >
      <div className="flex flex-wrap gap-2" role="group" aria-label="Choisir une opération">
        {ops.map(o => (
          <Button
            key={o}
            size="sm"
            variant={op === o ? 'primary' : 'secondary'}
            onClick={() => {
              setOp(o);
              setError(null);
              setNotice(null);
              setQuote(null);
            }}
          >
            {OP_LABEL[o]}
          </Button>
        ))}
      </div>
      {op ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <SearchableSelect
            label="Contrat"
            value={contractId}
            onChange={e => {
              setContractId(e.target.value);
              setQuote(null);
            }}
            placeholder="Choisir un contrat en cours"
            options={contracts.map(c => ({
              value: c.id,
              label: `${c.contractNo} — ${c.clientName ?? ''}`,
            }))}
          />
          {op === 'encaisser' || op === 'anticiper' ? (
            <>
              <Input
                label="Montant"
                type="number"
                min={0}
                prefix="FCFA"
                value={f.amount ?? ''}
                onChange={set('amount')}
              />
              <SearchableSelect
                label="Canal"
                value={f.channel ?? 'mobile_money'}
                onChange={set('channel')}
                options={Object.entries(CHANNEL_LABEL)
                  .filter(([v]) => op === 'encaisser' || v !== 'hors_ligne')
                  .map(([value, label]) => ({ value, label }))}
              />
              {channel === 'guichet' ? (
                <SearchableSelect
                  label="Caisse"
                  value={f.registerId ?? ''}
                  onChange={set('registerId')}
                  placeholder="Choisir une caisse"
                  options={registers.map(r => ({ value: r.id, label: r.name }))}
                />
              ) : null}
            </>
          ) : null}
          {op === 'moratoire' || op === 'reechelonner' ? (
            <Input
              label="Durée"
              type="number"
              min={1}
              max={12}
              suffix="mois"
              value={f.months ?? ''}
              onChange={set('months')}
            />
          ) : null}
          {op === 'moratoire' ? (
            <Input label="Motif" value={f.reason ?? ''} onChange={set('reason')} />
          ) : null}
          {op === 'reechelonner' ? (
            <Input
              label="Apport"
              type="number"
              min={0}
              prefix="FCFA"
              value={f.downPayment ?? ''}
              onChange={set('downPayment')}
            />
          ) : null}
          <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
            {op === 'anticiper' ? (
              <Button
                variant="secondary"
                disabled={busy || !contractId}
                onClick={() => void getQuote()}
              >
                Voir le solde (devis)
              </Button>
            ) : null}
            <Button isLoading={busy} disabled={busy} onClick={() => void submit()}>
              Confirmer
            </Button>
            {op === 'anticiper' && quote ? (
              <Button
                variant="tertiary"
                onClick={() => {
                  setOp('encaisser');
                  setF(p => ({ ...p, amount: String(quote.totalDue) }));
                }}
              >
                Solder : encaisser {fmt(quote.totalDue)}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger mt-4 rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success mt-4 rounded-xl px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
    </Card>
  );
}
