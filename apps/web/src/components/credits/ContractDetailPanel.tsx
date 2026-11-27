'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import { fetchContractDetail, type ContractDetail } from '../../lib/credits';
import { ContractCalendar } from '../calendars/ContractCalendar';
import { Badge, LoadingPanel, Tabs } from '../ui';

import { AmortizationTable } from './AmortizationTable';
import { CHANNEL_LABEL, CONTRACT_LABEL, GUARANTEE_LABEL, fmt, fmtDate } from './format';

/** Détail d'un contrat : synthèse, tableau d'amortissement complet, garanties, versements. */
export function ContractDetailPanel({ contractId }: { contractId: string }) {
  const [detail, setDetail] = useState<ContractDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchContractDetail(contractId)
      .then(d => !cancelled && setDetail(d))
      .catch(
        err =>
          !cancelled && setError(err instanceof ApiError ? err.message : 'Contrat indisponible.')
      );
    return () => {
      cancelled = true;
    };
  }, [contractId]);

  if (error) {
    return (
      <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
        {error}
      </p>
    );
  }
  if (!detail) return <LoadingPanel />;
  const c = detail.contract;
  const t = detail.totals;

  return (
    <Tabs
      ariaLabel="Détails du contrat"
      tabs={[
        {
          id: 'synthese',
          label: 'Synthèse',
          content: (
            <div className="space-y-2 text-sm">
              <p>
                <Badge tone={c.status === 'actif' ? 'success' : 'neutral'}>
                  {CONTRACT_LABEL[c.status] ?? c.status}
                </Badge>{' '}
                {c.clientName} · {c.productName}
              </p>
              <p>
                Montant {fmt(c.amount)} · taux{' '}
                {c.interestRate == null
                  ? '—'
                  : `${(c.interestRate * 100).toLocaleString('fr-FR')} %`}{' '}
                · émis le {fmtDate(c.issuedAt)} · fin {fmtDate(c.maturityDate)}
              </p>
              <p>
                Capital restant dû <strong>{fmt(t.outstandingPrincipal)}</strong> · reste à payer{' '}
                <strong>{fmt(t.remaining)}</strong> · {t.overdueCount} échéance(s) en retard
                {t.suspendedCount > 0 ? ` · ${t.suspendedCount} suspendue(s)` : ''}
              </p>
            </div>
          ),
        },
        {
          id: 'amortissement',
          label: 'Amortissement',
          content: <AmortizationTable schedule={detail.schedule} totals={t} />,
        },
        {
          id: 'calendrier',
          label: 'Calendrier',
          content: <ContractCalendar schedule={detail.schedule} />,
        },
        {
          id: 'garanties',
          label: `Garanties (${detail.guarantees.length})`,
          content:
            detail.guarantees.length === 0 ? (
              <p className="text-muted text-sm">Aucune garantie sur ce contrat.</p>
            ) : (
              <ul className="divide-hairline divide-y text-sm">
                {detail.guarantees.map(g => (
                  <li key={g.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {GUARANTEE_LABEL[g.type] ?? g.type}
                      {g.description ? (
                        <span className="text-muted"> · {g.description}</span>
                      ) : null}{' '}
                      ({g.status})
                    </span>
                    <span className="tabular font-medium">{fmt(g.valuation)}</span>
                  </li>
                ))}
              </ul>
            ),
        },
        {
          id: 'versements',
          label: `Versements (${detail.repayments.length})`,
          content:
            detail.repayments.length === 0 ? (
              <p className="text-muted text-sm">Aucun versement enregistré.</p>
            ) : (
              <ul className="divide-hairline divide-y text-sm">
                {detail.repayments.map(r => (
                  <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2">
                    <span>
                      {fmtDate(r.createdAt)} · {CHANNEL_LABEL[r.channel] ?? r.channel}
                    </span>
                    <span className="tabular font-medium">{fmt(r.amount)}</span>
                  </li>
                ))}
              </ul>
            ),
        },
      ]}
    />
  );
}
