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

/** Panneau de contenu — filet fin, pas d'ombre (modèle Stripe / Primer).
 *  L'en-tête est séparé du corps par un filet ; les actions restent à droite. */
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
    <section className={`border-hairline bg-surface rounded-xl border ${className}`}>
      {title || actions ? (
        <header className="border-hairline flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h3 className="font-display text-ink text-[15px] font-semibold">{title}</h3>
            {subtitle ? <p className="text-muted mt-0.5 text-xs">{subtitle}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={padded ? 'p-4 sm:p-5' : ''}>{children}</div>
      {footer ? (
        <footer className="border-hairline bg-subtle/50 text-muted flex items-center justify-between gap-3 rounded-b-xl border-t px-4 py-3 text-sm sm:px-5">
          {footer}
        </footer>
      ) : null}
    </section>
  );
}
