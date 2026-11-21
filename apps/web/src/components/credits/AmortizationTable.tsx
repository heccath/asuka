'use client';

import type { ScheduleLine, ScheduleTotals } from '../../lib/credits';
import { Badge, type BadgeTone } from '../ui';

import { INSTALLMENT_LABEL, fmtDate } from './format';

const TONE: Record<string, BadgeTone> = {
  payee: 'success',
  partielle: 'warning',
  impayee: 'danger',
  suspendue: 'neutral',
  a_venir: 'neutral',
};

const n = (v: number): string => v.toLocaleString('fr-FR');

/** Tableau d'amortissement complet : capital, intérêts, frais, payé et restant par échéance. */
export function AmortizationTable({
  schedule,
  totals,
}: {
  schedule: ScheduleLine[];
  totals: ScheduleTotals;
}) {
  if (schedule.length === 0) {
    return <p className="text-muted text-sm">Aucune échéance générée pour ce contrat.</p>;
  }
  return (
    <div className="border-hairline overflow-x-auto rounded-xl border">
      <table className="w-full min-w-[720px] text-sm">
        <caption className="sr-only">Tableau d&apos;amortissement</caption>
        <thead className="bg-subtle text-muted text-left text-xs">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              N°
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Échéance
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Capital
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Intérêts
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Frais
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Total
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Payé
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Restant
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Statut
            </th>
          </tr>
        </thead>
        <tbody>
          {schedule.map(s => (
            <tr key={s.id} className="border-hairline border-t">
              <td className="tabular text-muted px-3 py-2">{s.n}</td>
              <td className="px-3 py-2">
                {fmtDate(s.dueDate)}
                {s.scheduleType !== 'initial' ? (
                  <span className="text-muted ml-1 text-xs">({s.scheduleType})</span>
                ) : null}
              </td>
              <td className="tabular px-3 py-2 text-right">{n(s.principal)}</td>
              <td className="tabular px-3 py-2 text-right">{n(s.interest)}</td>
              <td className="tabular px-3 py-2 text-right">{n(s.fees)}</td>
              <td className="tabular px-3 py-2 text-right font-medium">{n(s.total)}</td>
              <td className="tabular px-3 py-2 text-right">{n(s.paidAmount)}</td>
              <td className="tabular px-3 py-2 text-right">{n(s.remaining)}</td>
              <td className="px-3 py-2">
                <Badge tone={s.overdue ? 'danger' : (TONE[s.status] ?? 'neutral')}>
                  {s.overdue ? 'En retard' : (INSTALLMENT_LABEL[s.status] ?? s.status)}
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-subtle font-medium">
          <tr className="border-hairline border-t">
            <td className="px-3 py-2" colSpan={2}>
              Total ({totals.paidCount}/{totals.installments} payées)
            </td>
            <td className="tabular px-3 py-2 text-right">{n(totals.principal)}</td>
            <td className="tabular px-3 py-2 text-right">{n(totals.interest)}</td>
            <td className="tabular px-3 py-2 text-right">{n(totals.fees)}</td>
            <td className="tabular px-3 py-2 text-right">{n(totals.total)}</td>
            <td className="tabular px-3 py-2 text-right">{n(totals.paid)}</td>
            <td className="tabular px-3 py-2 text-right">{n(totals.remaining)}</td>
            <td className="px-3 py-2" />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
