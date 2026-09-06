'use client';

import { useEffect, useState } from 'react';

import { Card, LoadingPanel, StatCard } from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  clientPortfolio,
  demoClientPortfolio,
  type ClientPortfolio,
} from '../../../lib/client-portal';

const demo =
  typeof window !== 'undefined' ? window.localStorage.getItem('asuka_client_demo') === '1' : false;

function fmt(n: number): string {
  return n.toLocaleString('fr-FR') + ' FCFA';
}

function dateFr(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

// Portefeuille client (E6) : contrats, prochaines échéances, épargne.
// Mode réel (API) sans repli sur les données de démonstration.
export default function ClientPortfolioPage() {
  const [portfolio, setPortfolio] = useState<ClientPortfolio | null>(
    demo ? demoClientPortfolio : null
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!demo);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    void (async () => {
      try {
        const data = await clientPortfolio();
        if (!cancelled) setPortfolio(data);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'API indisponible — impossible de charger votre portefeuille.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <LoadingPanel
        label="Chargement de votre portefeuille…"
        hint="Contrats, échéances et épargne"
      />
    );
  }

  if (error || !portfolio) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-semibold text-slate-900">Mon portefeuille</h1>
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {error ?? 'Votre portefeuille est indisponible.'}
        </p>
      </div>
    );
  }

  const active = portfolio.contracts.filter(c => c.status === 'actif');
  const encours = active.reduce((sum, c) => sum + Number(c.amount), 0);
  const next = portfolio.installments
    .filter(i => i.status !== 'paye')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const savingsTotal = portfolio.savings.reduce((s, a) => s + Number(a.balance), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Bonjour {portfolio.client.name}</h1>
        <p className="mt-1 text-sm text-slate-500">{portfolio.client.phone}</p>
      </div>

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Encours de crédit"
          value={fmt(encours)}
          hint={`${active.length} contrat(s) actif(s)`}
        />
        <StatCard
          label="Prochaine échéance"
          value={next ? fmt(Number(next.total) - Number(next.paidAmount)) : '—'}
          hint={next ? dateFr(next.dueDate) : 'Aucune échéance'}
        />
        <StatCard
          label="Épargne disponible"
          value={fmt(savingsTotal)}
          hint={`${portfolio.savings.length} compte(s)`}
        />
      </div>

      <Card>
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Mes crédits</h2>
        </div>
        <ul className="divide-y divide-slate-100">
          {portfolio.contracts.length === 0 ? (
            <li className="px-4 py-6 text-sm text-slate-500">Aucun contrat de crédit.</li>
          ) : (
            portfolio.contracts.map(c => (
              <li key={c.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{c.no}</p>
                  <p className="text-xs text-slate-500">
                    {c.type === 'credit_individuel' ? 'Crédit individuel' : c.type} · échéance{' '}
                    {dateFr(c.maturityDate)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="tabular text-sm font-semibold text-slate-900">
                    {fmt(Number(c.amount))}
                  </p>
                  <p className="text-xs text-slate-500">{c.status}</p>
                </div>
              </li>
            ))
          )}
        </ul>
      </Card>

      <Card>
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Prochaines échéances</h2>
        </div>
        <ul className="divide-y divide-slate-100">
          {portfolio.installments.length === 0 ? (
            <li className="px-4 py-6 text-sm text-slate-500">Aucune échéance planifiée.</li>
          ) : (
            portfolio.installments
              .filter(i => i.status !== 'paye')
              .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
              .slice(0, 5)
              .map(i => (
                <li key={i.id} className="flex items-center justify-between px-4 py-3">
                  <p className="text-sm text-slate-700">{dateFr(i.dueDate)}</p>
                  <div className="text-right">
                    <p className="tabular text-sm font-semibold text-slate-900">
                      {fmt(Number(i.total) - Number(i.paidAmount))}
                    </p>
                    {i.status === 'en_retard' ? (
                      <p className="text-danger text-xs font-medium">En retard</p>
                    ) : (
                      <p className="text-xs text-slate-500">À venir</p>
                    )}
                  </div>
                </li>
              ))
          )}
        </ul>
      </Card>

      <Card>
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Mon épargne</h2>
        </div>
        <ul className="divide-y divide-slate-100">
          {portfolio.savings.length === 0 ? (
            <li className="px-4 py-6 text-sm text-slate-500">Aucun compte d&apos;épargne.</li>
          ) : (
            portfolio.savings.map(s => (
              <li key={s.id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{s.accountNo}</p>
                  <p className="text-xs text-slate-500">
                    {s.status === 'actif' ? 'Actif' : s.status}
                    {Number(s.blockedAmount) > 0
                      ? ` · bloqué : ${fmt(Number(s.blockedAmount))}`
                      : ''}
                  </p>
                </div>
                <p className="tabular text-sm font-semibold text-slate-900">
                  {fmt(Number(s.balance))}
                </p>
              </li>
            ))
          )}
        </ul>
      </Card>
    </div>
  );
}
