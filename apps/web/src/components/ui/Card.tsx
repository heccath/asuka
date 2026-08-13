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
    <section className={`shadow-card rounded-xl border border-slate-200 bg-white ${className}`}>
      {title || actions ? (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">{title}</h3>
            {subtitle ? <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={padded ? 'p-5' : ''}>{children}</div>
      {footer ? (
        <footer className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-sm text-slate-500">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}
