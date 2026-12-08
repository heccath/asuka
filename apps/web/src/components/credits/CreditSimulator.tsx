'use client';

import { useState } from 'react';

import { ApiError } from '../../lib/api';
import { simulateCreditApi, type CreditSimulation } from '../../lib/credits';
import { Button, Card, Input, SearchableSelect } from '../ui';

import { fmt, fmtDate } from './format';

/** Simulateur de crédit branché sur POST /credits/simulate (aucune demande créée). */
export function CreditSimulator({
  products,
  isDemo,
}: {
  products: { id: string; name: string }[];
  isDemo: boolean;
}) {
  const [productId, setProductId] = useState('');
  const [amount, setAmount] = useState('');
  const [duration, setDuration] = useState('');
  const [result, setResult] = useState<CreditSimulation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (): Promise<void> => {
    const a = Number(amount);
    const d = Number(duration);
    if (!productId) return setError('Choisissez un produit.');
    if (!Number.isFinite(a) || a <= 0) return setError('Montant invalide.');
    if (!Number.isInteger(d) || d <= 0) return setError('Durée invalide (mois).');
    setBusy(true);
    setError(null);
    try {
      setResult(await simulateCreditApi({ productId, amount: a, duration: d }));
    } catch (err) {
      setResult(null);
      setError(err instanceof ApiError ? err.message : 'Simulation impossible.');
    } finally {
      setBusy(false);
    }
  };

  if (isDemo) {
    return <p className="text-muted text-sm">Le simulateur nécessite l&apos;API (hors démo).</p>;
  }

  return (
    <Card title="Simulateur de crédit" subtitle="Indicatif — aucune demande n'est créée">
      <div className="grid gap-4 sm:grid-cols-3">
        <SearchableSelect
          label="Produit"
          value={productId}
          onChange={e => setProductId(e.target.value)}
          placeholder="Choisir un produit"
          options={products.map(p => ({ value: p.id, label: p.name }))}
        />
        <Input
          label="Montant"
          type="number"
          min={0}
          prefix="FCFA"
          value={amount}
          onChange={e => setAmount(e.target.value)}
        />
        <Input
          label="Durée"
          type="number"
          min={1}
          suffix="mois"
          value={duration}
          onChange={e => setDuration(e.target.value)}
        />
      </div>
      <div className="mt-4">
        <Button isLoading={busy} disabled={busy} onClick={() => void run()}>
          Simuler
        </Button>
      </div>
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger mt-4 rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {result ? (
        <div className="mt-4 space-y-3 text-sm">
          <p>
            Mensualité moyenne <strong>{fmt(result.monthlyPayment)}</strong> · intérêts{' '}
            {fmt(result.totalInterest)} · frais {fmt(result.totalFees)} · total à rembourser{' '}
            {fmt(result.totalRepayable)} · TEG {result.teg.toLocaleString('fr-FR')} %
          </p>
          <div className="border-hairline overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[480px] text-sm">
              <caption className="sr-only">Échéancier simulé</caption>
              <thead className="bg-subtle text-muted text-left text-xs">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    N°
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Échéance
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Capital
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Intérêts
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.schedule.map(s => (
                  <tr key={s.n} className="border-hairline border-t">
                    <td className="tabular px-3 py-2">{s.n}</td>
                    <td className="px-3 py-2">{fmtDate(s.dueDate)}</td>
                    <td className="tabular px-3 py-2 text-right">
                      {s.principal.toLocaleString('fr-FR')}
                    </td>
                    <td className="tabular px-3 py-2 text-right">
                      {s.interest.toLocaleString('fr-FR')}
                    </td>
                    <td className="tabular px-3 py-2 text-right font-medium">
                      {s.total.toLocaleString('fr-FR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
