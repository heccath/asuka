'use client';

import type { ReactNode } from 'react';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}

/** Panneau de contenu — titre clair, actions alignées à droite. */
export function Card({
  title,
  subtitle,
  actions,
  footer,
  children,
  className = '',
  padded = true,
}: CardProps) {
  return (
    <section
      className={`shadow-card rounded-3xl border border-white/[0.06] bg-slate-950 ${className}`}
    >
      {title || actions ? (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4 pb-3">
          <div>
            <h3 className="font-display text-sm font-semibold tracking-tight text-slate-100">
              {title}
            </h3>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={padded ? 'p-5' : ''}>{children}</div>
      {footer ? (
        <footer className="flex items-center justify-between gap-3 rounded-b-3xl border-t border-white/[0.06] bg-slate-900/60 px-5 py-3 text-sm text-slate-400">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}
