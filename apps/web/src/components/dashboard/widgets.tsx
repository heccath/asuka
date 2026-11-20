'use client';

// Petits éléments de visualisation du tableau de bord — SVG/CSS natifs, aucune
// dépendance de graphique. Chaque valeur est TOUJOURS écrite en texte à côté de
// sa représentation visuelle : la couleur ou la longueur d'une barre ne portent
// jamais l'information seules.
import type { ReactNode } from 'react';

/** Jauge horizontale : un ratio exprimé en pourcentage. */
export function Meter({
  label,
  value,
  percent,
  hint,
}: {
  label: string;
  /** Valeur affichée (ex. « 62,4 % »). */
  value: string;
  /** 0–100, borné à l'affichage. */
  percent: number;
  hint?: ReactNode;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className="min-w-0">
      <p className="text-muted text-sm">{label}</p>
      <p className="font-display tabular text-ink mt-1 text-2xl leading-none font-semibold">
        {value}
      </p>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        className="bg-subtle mt-3 h-1.5 overflow-hidden rounded-full"
      >
        <div
          className="bg-primary-600 h-full rounded-full transition-[width] duration-700 ease-out"
          style={{ width: `${clamped}%` }}
        />
      </div>
      {hint ? <p className="text-muted mt-2 text-xs">{hint}</p> : null}
    </div>
  );
}

/** Barre empilée à deux segments (ex. encours + épargne d'une structure). */
export function StackedBar({
  a,
  b,
  max,
  label,
}: {
  a: number;
  b: number;
  /** Total de la plus grosse barre : sert d'échelle commune. */
  max: number;
  label: string;
}) {
  const scale = Math.max(1, max);
  const pctA = (a / scale) * 100;
  const pctB = (b / scale) * 100;
  return (
    <div
      role="img"
      aria-label={label}
      className="bg-subtle flex h-2 w-full overflow-hidden rounded-full"
    >
      <div className="bg-primary-600 h-full" style={{ width: `${pctA}%` }} />
      <div className="bg-ochre h-full" style={{ width: `${pctB}%` }} />
    </div>
  );
}

/** Rectangle de chargement : garde la mise en page stable avant l'arrivée des données. */
export function Skeleton({ className = '' }: { className?: string }) {
  return <span aria-hidden className={`bg-subtle block animate-pulse rounded-md ${className}`} />;
}
