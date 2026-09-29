'use client';

import type { ReactNode } from 'react';

export interface PageHeaderProps {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  /** Actions alignées à droite (boutons, liens). */
  actions?: ReactNode;
  /** Rendu élargi — réservé aux tableaux de bord. */
  large?: boolean;
  /** Ligne(s) supplémentaire(s) sous la description. */
  children?: ReactNode;
}

/** En-tête de page — eyebrow + titre + description, actions à droite.
 *  Garantit l'alignement et la hiérarchie typographique sur toutes les pages. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  large = false,
  children,
}: PageHeaderProps) {
  return (
    <section className={actions ? 'flex flex-wrap items-end justify-between gap-4' : undefined}>
      <div>
        <p className="text-accent-hover text-xs font-semibold tracking-widest uppercase">
          {eyebrow}
        </p>
        <h1
          className={`text-ink font-semibold tracking-tight ${
            large ? 'font-display mt-1.5 text-3xl' : 'mt-1 text-2xl'
          }`}
        >
          {title}
        </h1>
        {description ? <p className="text-muted mt-1 max-w-2xl text-sm">{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </section>
  );
}
