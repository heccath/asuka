'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { Tabs } from './Tabs';

export interface RecordPanelTab {
  id: string;
  label: string;
  content: ReactNode;
}

export interface RecordPanelProps {
  open: boolean;
  onClose: () => void;
  /** Nom de l'élément, en titre. */
  title: string;
  /** Identifiant court, statut ou date : une ligne sous le titre. */
  subtitle?: ReactNode;
  tabs: RecordPanelTab[];
  /** Onglet ouvert à l'ouverture (par défaut le premier). */
  defaultTab?: string;
}

/**
 * Fiche d'un élément : un panneau latéral (plein écran sur mobile) avec le nom,
 * puis des onglets. Tout ce qu'on peut faire sur l'élément vit ici : la lecture,
 * la modification et la gestion (onglet « Gérer ») restent visibles ensemble, au
 * lieu de fenêtres séparées qui se masquent les unes les autres.
 */
export function RecordPanel({
  open,
  onClose,
  title,
  subtitle,
  tabs,
  defaultTab,
}: RecordPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const [active, setActive] = useState<string>(defaultTab ?? tabs[0]?.id ?? '');

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Repart de l'onglet par défaut seulement au moment de l'ouverture. Ni le titre ni la
  // liste des onglets ne doivent déclencher ce retour : le titre change quand les données
  // arrivent, et la liste est recréée à chaque rendu.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) setActive(defaultTab ?? tabs[0]?.id ?? '');
    wasOpen.current = open;
  }, [open, defaultTab, tabs]);

  useEffect(() => {
    if (!open) return;
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    panelRef.current?.querySelector<HTMLElement>('button, input, select, [tabindex]')?.focus();

    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onCloseRef.current();
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      document.removeEventListener('keydown', onKey);
      previouslyFocused.current?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="animate-overlay-in fixed inset-0 z-50 flex justify-end bg-black/50"
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="animate-panel-in border-hairline bg-surface shadow-pop flex h-full w-full flex-col border-l sm:max-w-xl"
      >
        <header className="border-hairline flex shrink-0 items-start justify-between gap-4 border-b px-5 pt-5 pb-4 sm:px-6">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-display text-ink truncate text-xl font-semibold tracking-tight"
            >
              {title}
            </h2>
            {subtitle ? <div className="text-muted mt-1 text-sm">{subtitle}</div> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fiche"
            className="text-faint hover:bg-subtle hover:text-ink -mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-lg transition-colors"
          >
            <svg aria-hidden className="size-5" viewBox="0 0 20 20" fill="currentColor">
              <path d="M6.3 6.3a1 1 0 0 1 1.4 0L10 8.6l2.3-2.3a1 1 0 1 1 1.4 1.4L11.4 10l2.3 2.3a1 1 0 0 1-1.4 1.4L10 11.4l-2.3 2.3a1 1 0 0 1-1.4-1.4L8.6 10 6.3 7.7a1 1 0 0 1 0-1.4Z" />
            </svg>
          </button>
        </header>

        <div className="min-h-0 flex-1 scrollbar-none overflow-y-auto px-5 pt-3 pb-5 sm:px-6">
          <Tabs
            ariaLabel="Sections de la fiche"
            activeId={active}
            onChange={setActive}
            tabs={tabs.map(t => ({ id: t.id, label: t.label, content: t.content }))}
          />
        </div>
      </div>
    </div>
  );
}

export interface ActionItem {
  label: string;
  description?: string;
  onClick: () => void;
  disabled?: boolean;
  /** `danger` : action qui ferme ou bloque l'élément (confirmation requise en amont). */
  tone?: 'neutral' | 'danger';
}

/**
 * Liste d'actions d'une fiche, groupée sous un titre (« Statut », « Fin de vie »…).
 * Chaque action a un libellé et une phrase qui dit ce qu'elle produit.
 */
export function ActionGroup({
  title,
  items,
  empty,
}: {
  title: string;
  items: ActionItem[];
  /** Message si le groupe ne contient aucune action disponible. */
  empty?: string;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-ink text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="text-muted text-sm">{empty ?? 'Aucune action disponible.'}</p>
      ) : (
        <ul className="divide-hairline divide-y">
          {items.map(item => (
            <li key={item.label} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p
                  className={`text-sm font-medium ${item.tone === 'danger' ? 'text-danger' : 'text-ink'}`}
                >
                  {item.label}
                </p>
                {item.description ? (
                  <p className="text-muted mt-0.5 text-xs">{item.description}</p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={item.onClick}
                disabled={item.disabled}
                className={`h-9 shrink-0 rounded-lg border px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  item.tone === 'danger'
                    ? 'border-danger/30 text-danger hover:bg-danger-bg'
                    : 'border-border text-ink hover:bg-subtle'
                }`}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Ligne « libellé : valeur » d'un aperçu de fiche. */
export function FactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-hairline flex items-baseline justify-between gap-4 border-b py-2.5 last:border-b-0">
      <dt className="text-muted text-sm">{label}</dt>
      <dd className="text-ink min-w-0 truncate text-right text-sm font-medium">{children}</dd>
    </div>
  );
}

export interface RecordListItem {
  key: string;
  title: ReactNode;
  /** Ligne secondaire : rang, date, montant, motif… */
  meta?: ReactNode;
  /** Badge ou montant aligné à droite. */
  trailing?: ReactNode;
}

/**
 * Liste de lignes liées à l'élément (membres, sessions, mouvements). Chaque ligne
 * porte son détail : on lit l'information sans ouvrir une seconde fenêtre.
 */
export function RecordList({
  items,
  empty,
  ariaLabel,
}: {
  items: RecordListItem[];
  empty: string;
  ariaLabel: string;
}) {
  if (items.length === 0) return <p className="text-muted text-sm">{empty}</p>;
  return (
    <ul
      aria-label={ariaLabel}
      className="divide-hairline border-hairline divide-y rounded-xl border"
    >
      {items.map(item => (
        <li key={item.key} className="flex items-center justify-between gap-3 px-3 py-2.5">
          <div className="min-w-0">
            <p className="text-ink truncate text-sm font-medium">{item.title}</p>
            {item.meta ? <p className="text-muted mt-0.5 text-xs">{item.meta}</p> : null}
          </div>
          {item.trailing ? <div className="shrink-0">{item.trailing}</div> : null}
        </li>
      ))}
    </ul>
  );
}

/** Bandeau de mode démo : dit pourquoi les actions de la fiche sont désactivées. */
export function DemoNotice({ children }: { children: ReactNode }) {
  return (
    <p role="note" className="bg-warning-bg text-warning rounded-lg px-3 py-2 text-sm font-medium">
      {children}
    </p>
  );
}
