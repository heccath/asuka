'use client';

import { useState } from 'react';

import { Button, Card, Input } from '../../../components/ui';

// Simulateur public (E6) : calcul d'échéancier côté client — mensualité
// constante (méthode linéaire mensuelle), intérêts totaux et tableau.
function fmt(n: number): string {
  return n.toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' FCFA';
}

export default function ClientSimulatorPage() {
  const [amount, setAmount] = useState(250000);
  const [duration, setDuration] = useState(12);
  const [rate, setRate] = useState(12);
  const [result, setResult] = useState<null | {
    monthly: number;
    totalInterest: number;
    totalDue: number;
    rows: Array<{ n: number; dueDate: string; principal: number; interest: number; total: number; balance: number }>;
  }>(null);

  const compute = () => {
    const a = Number(amount);
    const m = Number(duration);
    const r = Number(rate) / 100 / 12;
    if (a <= 0 || m <= 0 || Number(rate) < 0) return;
    const monthly = r === 0 ? a / m : (a * r * (1 + r) ** m) / ((1 + r) ** m - 1);
    let balance = a;
    const rows = [];
    const now = new Date();
    for (let n = 1; n <= m; n += 1) {
      const interest = balance * r;
      const principal = monthly - interest;
      balance = Math.max(0, balance - principal);
      const dueDate = new Date(now.getFullYear(), now.getMonth() + n, 1);
      rows.push({
        n,
        dueDate: dueDate.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' }),
        principal,
        interest,
        total: monthly,
        balance,
      });
    }
    setResult({
      monthly,
      totalInterest: monthly * m - a,
      totalDue: monthly * m,
      rows,
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Simulateur de crédit</h1>
        <p className="mt-1 text-sm text-slate-500">
          Estimez votre mensualité — sans engagement, aucune donnée n&apos;est enregistrée.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <div className="space-y-4 p-6">
            <Input
              label="Montant souhaité (FCFA)"
              type="number"
              min={10000}
              value={String(amount)}
              onChange={e => setAmount(Number(e.target.value))}
            />
            <Input
              label="Durée (mois)"
              type="number"
              min={1}
              max={60}
              value={String(duration)}
              onChange={e => setDuration(Number(e.target.value))}
            />
            <Input
              label="Taux annuel (%)"
              type="number"
              min={0}
              step={0.5}
              value={String(rate)}
              onChange={e => setRate(Number(e.target.value))}
            />
            <Button className="w-full" onClick={compute}>
              Calculer
            </Button>
          </div>
        </Card>

        {result ? (
          <Card>
            <div className="space-y-4 p-6">
              <div>
                <p className="text-sm text-slate-500">Mensualité estimée</p>
                <p className="text-2xl font-semibold tabular text-primary-700">
                  {fmt(result.monthly)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-slate-500">Intérêts totaux</p>
                  <p className="font-semibold tabular text-slate-900">{fmt(result.totalInterest)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-slate-500">Coût total</p>
                  <p className="font-semibold tabular text-slate-900">{fmt(result.totalDue)}</p>
                </div>
              </div>
              <p className="text-xs text-slate-400">
                Estimation indicative (amortissement linéaire). Le taux réel dépend de votre profil et du
                produit choisi.
              </p>
            </div>
          </Card>
        ) : null}
      </div>

      {result ? (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2">#</th>
                  <th className="px-4 py-2">Échéance</th>
                  <th className="px-4 py-2 text-right">Capital</th>
                  <th className="px-4 py-2 text-right">Intérêts</th>
                  <th className="px-4 py-2 text-right">Mensualité</th>
                  <th className="px-4 py-2 text-right">Solde restant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.map(row => (
                  <tr key={row.n}>
                    <td className="px-4 py-2 text-slate-500">{row.n}</td>
                    <td className="px-4 py-2 text-slate-700">{row.dueDate}</td>
                    <td className="px-4 py-2 text-right tabular">{fmt(row.principal)}</td>
                    <td className="px-4 py-2 text-right tabular">{fmt(row.interest)}</td>
                    <td className="px-4 py-2 text-right font-medium tabular">{fmt(row.total)}</td>
                    <td className="px-4 py-2 text-right tabular">{fmt(row.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
