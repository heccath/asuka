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
  brand: { icon: 'bg-primary-50 text-primary-700', ring: 'ring-primary-100' },
  success: { icon: 'bg-success-bg text-success', ring: 'ring-success/15' },
  warning: { icon: 'bg-warning-bg text-warning', ring: 'ring-warning/20' },
  danger: { icon: 'bg-danger-bg text-danger', ring: 'ring-danger/15' },
  neutral: { icon: 'bg-slate-100 text-slate-600', ring: 'ring-slate-200' },
} as const;

/** Indicateur clé (KPI) — montant en chiffres tabulaires, alignement précis. */
export function StatCard({ label, value, delta, icon, tone = 'brand', hint }: StatCardProps) {
  const t = toneMap[tone];
  return (
    <article
      className={`rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm ring-1 ring-inset ${t.ring}`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{label}</p>
        {icon ? (
          <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${t.icon}`}>
            {icon}
          </span>
        ) : null}
      </div>
      <p className="font-display tabular mt-2 text-[26px] leading-tight font-semibold tracking-tight text-slate-900">
        {value}
      </p>
      <div className="mt-1 flex items-center gap-2 text-xs">
        {delta ? (
          <span
            className={`inline-flex items-center gap-1 font-medium ${
              delta.positive === false
                ? 'text-danger'
                : delta.positive === true
                  ? 'text-success'
                  : 'text-slate-500'
            }`}
          >
            <svg
              aria-hidden
              className={`size-3 ${delta.direction === 'down' ? 'rotate-180' : ''}`}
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
        {hint ? <span className="text-slate-500">{hint}</span> : null}
      </div>
    </article>
  );
}
