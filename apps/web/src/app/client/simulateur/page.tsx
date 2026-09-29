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
    rows: Array<{
      n: number;
      dueDate: string;
      principal: number;
      interest: number;
      total: number;
      balance: number;
    }>;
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
        <h1 className="text-ink text-xl font-semibold">Simulateur de crédit</h1>
        <p className="text-muted mt-1 text-sm">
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
                <p className="text-muted text-sm">Mensualité estimée</p>
                <p className="tabular text-accent-hover text-2xl font-semibold">
                  {fmt(result.monthly)}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="bg-elevated rounded-xl px-3 py-2">
                  <p className="text-muted">Intérêts totaux</p>
                  <p className="tabular text-ink font-semibold">{fmt(result.totalInterest)}</p>
                </div>
                <div className="bg-elevated rounded-xl px-3 py-2">
                  <p className="text-muted">Coût total</p>
                  <p className="tabular text-ink font-semibold">{fmt(result.totalDue)}</p>
                </div>
              </div>
              <p className="text-muted text-xs">
                Estimation indicative (amortissement linéaire). Le taux réel dépend de votre profil
                et du produit choisi.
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
                <tr className="border-hairline text-muted border-b text-left text-xs tracking-wide uppercase">
                  <th className="px-4 py-2">#</th>
                  <th className="px-4 py-2">Échéance</th>
                  <th className="px-4 py-2 text-right">Capital</th>
                  <th className="px-4 py-2 text-right">Intérêts</th>
                  <th className="px-4 py-2 text-right">Mensualité</th>
                  <th className="px-4 py-2 text-right">Solde restant</th>
                </tr>
              </thead>
              <tbody className="divide-hairline divide-y">
                {result.rows.map(row => (
                  <tr key={row.n}>
                    <td className="text-muted px-4 py-2">{row.n}</td>
                    <td className="text-ink px-4 py-2">{row.dueDate}</td>
                    <td className="tabular px-4 py-2 text-right">{fmt(row.principal)}</td>
                    <td className="tabular px-4 py-2 text-right">{fmt(row.interest)}</td>
                    <td className="tabular px-4 py-2 text-right font-medium">{fmt(row.total)}</td>
                    <td className="tabular px-4 py-2 text-right">{fmt(row.balance)}</td>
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
