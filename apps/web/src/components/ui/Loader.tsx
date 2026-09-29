'use client';

// Loaders du design system « CloudBoard » — trois niveaux, un seul langage
// visuel (orbite conique + cœur de marque respirant) :
//   - Loader        : pulse orbitale inline (placeholders, tables, boutons) ;
//   - LoadingPanel  : bloc de chargement pour une zone de page (carte, détail) ;
//   - SplashLoader  : écran plein pendant la résolution de session (AuthGate).
// Toutes les animations sont neutralisées par prefers-reduced-motion
// (garde-fou global de globals.css). Keyframes : tokens.css §Loaders.

import { ThemeToggle } from '../layout/ThemeToggle';

/** Anneau conique en rotation — l'orbite (masque radial = anneau fin). */
function OrbitRing({ sizeClass, className = '' }: { sizeClass: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={`animate-loader-orbit relative inline-block rounded-full ${sizeClass} ${className}`}
      style={{
        background:
          'conic-gradient(from 0deg, transparent 0%, transparent 55%, var(--brand-500) 100%)',
        WebkitMask:
          'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))',
        mask: 'radial-gradient(farthest-side, transparent calc(100% - 3px), #000 calc(100% - 3px))',
      }}
    />
  );
}

/** Cœur respirant — point de marque (petites tailles) ou lettre « A » (grandes). */
function LoaderCore({ variant, className = '' }: { variant: 'dot' | 'brand'; className?: string }) {
  if (variant === 'dot') {
    return (
      <span
        aria-hidden
        className={`animate-loader-breathe from-primary-500 to-primary-700 absolute m-auto rounded-full bg-gradient-to-br ${className}`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`animate-loader-breathe from-primary-500 to-primary-700 font-display shadow-glow absolute m-auto grid place-items-center rounded-xl bg-gradient-to-br font-bold text-white ${className}`}
    >
      A
    </span>
  );
}

export interface LoaderProps {
  /** Taille de la pulse orbitale. */
  size?: 'sm' | 'md' | 'lg';
  /** Libellé affiché à côté de la pulse (optionnel). */
  label?: string;
  className?: string;
}

const LOADER_RING = { sm: 'size-5', md: 'size-8', lg: 'size-12' } as const;
const LOADER_CORE = { sm: 'size-1.5', md: 'size-2', lg: 'size-5 text-[9px]' } as const;
const LOADER_LABEL = { sm: 'text-xs', md: 'text-sm', lg: 'text-sm' } as const;

/** Pulse orbitale inline — remplace les « Chargement… » en texte brut. */
export function Loader({ size = 'md', label, className = '' }: LoaderProps) {
  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-2.5 ${className}`}
    >
      <span className="relative inline-grid place-items-center">
        <OrbitRing sizeClass={LOADER_RING[size]} />
        <LoaderCore variant={size === 'lg' ? 'brand' : 'dot'} className={LOADER_CORE[size]} />
      </span>
      {label ? (
        <span className={`animate-loader-fade-up text-muted font-medium ${LOADER_LABEL[size]}`}>
          {label}
        </span>
      ) : null}
      <span className="sr-only">Chargement en cours…</span>
    </span>
  );
}

export interface LoadingPanelProps {
  /** Libellé principal (ex. « Chargement du dossier client… »). */
  label?: string;
  /** Texte secondaire discret (ex. « Résolution via l'API »). */
  hint?: string;
  /** Hauteur minimale généreuse (défaut : true ; false = compact). */
  tall?: boolean;
  className?: string;
}

/** Panneau de chargement pour une zone de page — remplace les <p> isolés. */
export function LoadingPanel({
  label = 'Chargement…',
  hint,
  tall = true,
  className = '',
}: LoadingPanelProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`shadow-card animate-panel-in border-hairline bg-surface relative flex flex-col items-center justify-center gap-4 overflow-hidden rounded-2xl border px-6 ${
        tall ? 'min-h-52 py-12' : 'py-8'
      } ${className}`}
    >
      {/* Balayage lumineux — la page « travaille » */}
      <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <span className="animate-loader-sweep via-primary-950/30 absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent to-transparent" />
      </span>
      <span className="relative inline-grid place-items-center">
        <OrbitRing sizeClass="size-11" />
        <LoaderCore variant="brand" className="size-5 text-[10px]" />
      </span>
      <span className="relative text-center">
        <span className="animate-loader-fade-up text-ink block text-sm font-medium">{label}</span>
        {hint ? <span className="text-muted mt-0.5 block text-xs">{hint}</span> : null}
      </span>
      <span className="sr-only">Chargement en cours…</span>
    </div>
  );
}

/**
 * Splash de session — écran plein pendant la résolution du jeton et du
 * menu serveur (AuthGate). Fond canvas, halos de marque (même décor que la
 * page de connexion), orbite + cœur de marque, barre de progression fine.
 */
export function SplashLoader() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-canvas relative grid min-h-screen place-items-center overflow-hidden"
    >
      {/* Halos de marque — même décor que la sidebar / page de connexion */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(45% 35% at 20% 10%, rgb(139 92 246 / 0.09), transparent 70%), radial-gradient(40% 30% at 85% 90%, rgb(168 85 247 / 0.07), transparent 70%)',
        }}
      />
      <div className="relative flex flex-col items-center gap-5">
        <span className="relative inline-grid place-items-center">
          <OrbitRing sizeClass="size-14" />
          <LoaderCore variant="brand" className="size-7 text-base" />
        </span>
        <span className="text-center">
          <span className="animate-loader-fade-up font-display text-ink block text-sm font-semibold tracking-tight">
            Asuka
          </span>
          <span className="text-muted mt-0.5 block text-xs">Résolution de votre session…</span>
        </span>
        {/* Barre de progression indéterminée — fine, discrète */}
        <span aria-hidden className="bg-subtle h-0.5 w-40 overflow-hidden rounded-full">
          <span className="animate-loader-sweep from-primary-500 to-primary-400 block h-full w-1/3 rounded-full bg-gradient-to-r" />
        </span>
      </div>
      <span className="sr-only">Chargement de votre session…</span>

      {/* Bascule de thème — l'écran de chargement est le premier écran vu par
          l'utilisateur (AuthGate) : le contrôle doit y être accessible. */}
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>
    </div>
  );
}
