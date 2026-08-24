'use client';

import type { ReactNode } from 'react';

export interface StatCardProps {
  label: string;
  value: string;
  delta?: { value: string; direction: 'up' | 'down'; positive?: boolean };
  icon?: ReactNode;
  tone?: 'brand' | 'success' | 'warning' | 'danger' | 'neutral';
  hint?: string;
}

const toneMap = {
  brand: { icon: 'bg-primary-50 text-primary-700', bar: 'bg-primary-500' },
  success: { icon: 'bg-success-bg text-success', bar: 'bg-success' },
  warning: { icon: 'bg-warning-bg text-warning', bar: 'bg-warning' },
  danger: { icon: 'bg-danger-bg text-danger', bar: 'bg-danger' },
  neutral: { icon: 'bg-slate-100 text-slate-600', bar: 'bg-slate-300' },
} as const;

const deltaPill = {
  up: 'bg-success-bg text-success',
  down: 'bg-danger-bg text-danger',
  flat: 'bg-slate-100 text-slate-600',
} as const;

/** Indicateur clé (KPI) — chiffre display en tabulaire, « réglette registre »
 *  verticale à gauche du montant (signature visuelle du back-office). */
export function StatCard({ label, value, delta, icon, tone = 'brand', hint }: StatCardProps) {
  const t = toneMap[tone];
  return (
    <article className="group relative overflow-hidden rounded-2xl border border-black/[0.07] bg-white p-5 shadow-card transition-shadow duration-200 ease-out hover:shadow-lift">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
        {icon ? (
          <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${t.icon}`}>
            {icon}
          </span>
        ) : null}
      </div>
      <div className="mt-3 flex items-stretch gap-2.5">
        <span aria-hidden className={`w-[3px] shrink-0 rounded-full ${t.bar}`} />
        <p className="font-display tabular text-[28px] leading-none font-semibold tracking-tight text-slate-900">
          {value}
        </p>
      </div>
      <div className="mt-2.5 flex items-center gap-2 text-xs">
        {delta ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
              delta.positive === false
                ? deltaPill.down
                : delta.positive === true
                  ? deltaPill.up
                  : deltaPill.flat
            }`}
          >
            <svg
              aria-hidden
              className={`size-3 transition-transform ${delta.direction === 'down' ? 'rotate-180' : ''}`}
              viewBox="0 0 20 20"
              fill="currentColor"
            >
              <path
                fillRule="evenodd"
                d="M10 17a.75.75 0 0 1-.75-.75V5.61L5.3 9.57a.75.75 0 0 1-1.06-1.06l5.25-5.25a.75.75 0 0 1 1.06 0l5.25 5.25a.75.75 0 1 1-1.06 1.06l-3.95-3.96v10.64A.75.75 0 0 1 10 17Z"
                clipRule="evenodd"
              />
            </svg>
            {delta.value}
          </span>
        ) : null}
        {hint ? <span className="text-slate-400">{hint}</span> : null}
      </div>
    </article>
  );
}
