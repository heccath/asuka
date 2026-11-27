'use client';

// Graphiques du tableau de bord — SVG natif, couleurs par jetons de thème
// (--chart-1/2/3 : clair et sombre). Chaque graphique écrit ses valeurs en texte et
// fournit un tableau masqué visuellement pour les lecteurs d'écran : la couleur ne
// porte jamais l'information seule.
import type { ReactNode } from 'react';

const fmtCompact = (n: number): string =>
  new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export type ChartColor = 'chart-1' | 'chart-2' | 'chart-3';

export interface TrendSeries {
  label: string;
  values: number[];
  color: ChartColor;
  /** Aire remplie sous la courbe (une seule série par graphique recommandé). */
  area?: boolean;
}

export interface TrendChartProps {
  labels: string[];
  series: TrendSeries[];
  ariaLabel: string;
  /** Message affiché à la place du graphique quand il n'y a pas d'historique. */
  emptyMessage?: string;
  hasHistory?: boolean;
  height?: number;
}

/** Courbes sur 12 mois. Axe horizontal : mois ; axe vertical : montants compacts. */
export function TrendChart({
  labels,
  series,
  ariaLabel,
  emptyMessage = 'Historique insuffisant pour afficher la tendance.',
  hasHistory = true,
  height = 220,
}: TrendChartProps) {
  if (!hasHistory) {
    return (
      <div className="border-hairline text-muted flex h-40 items-center justify-center rounded-lg border border-dashed px-4 text-center text-sm">
        {emptyMessage}
      </div>
    );
  }

  const W = 640;
  const H = height;
  const PAD_L = 48;
  const PAD_R = 12;
  const PAD_T = 12;
  const PAD_B = 28;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const all = series.flatMap(s => s.values);
  const max = Math.max(1, ...all);
  const min = Math.min(0, ...all);
  const span = max - min || 1;
  const x = (i: number) =>
    PAD_L + (labels.length <= 1 ? innerW / 2 : (i * innerW) / (labels.length - 1));
  const y = (v: number) => PAD_T + innerH - ((v - min) / span) * innerH;
  const ticks = [min, min + span / 2, max];

  const pathFor = (values: number[]) =>
    values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');

  return (
    <figure className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs">
        {series.map(s => (
          <span key={s.label} className="text-muted flex items-center gap-1.5">
            <span
              aria-hidden
              className="size-2.5 rounded-sm"
              style={{ background: `var(--${s.color})` }}
            />
            {s.label}
          </span>
        ))}
      </div>
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        preserveAspectRatio="none"
        style={{ height }}
      >
        {ticks.map(t => (
          <g key={t}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={y(t)}
              y2={y(t)}
              style={{ stroke: 'var(--chart-grid)' }}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={PAD_L - 8}
              y={y(t) + 4}
              textAnchor="end"
              className="fill-current text-[11px]"
              style={{ fill: 'var(--muted)' }}
            >
              {fmtCompact(t)}
            </text>
          </g>
        ))}
        {labels.map((l, i) =>
          i % 2 === 0 || labels.length <= 6 ? (
            <text
              key={l}
              x={x(i)}
              y={H - 8}
              textAnchor="middle"
              style={{ fill: 'var(--muted)' }}
              className="text-[11px]"
            >
              {l}
            </text>
          ) : null
        )}
        {series.map(s => (
          <g key={s.label}>
            {s.area ? (
              <path
                d={`${pathFor(s.values)} L${x(s.values.length - 1).toFixed(1)} ${(PAD_T + innerH).toFixed(1)} L${x(0).toFixed(1)} ${(PAD_T + innerH).toFixed(1)} Z`}
                style={{ fill: `var(--${s.color})`, opacity: 0.12 }}
              />
            ) : null}
            <path
              d={pathFor(s.values)}
              fill="none"
              strokeWidth={2.25}
              strokeLinejoin="round"
              strokeLinecap="round"
              style={{ stroke: `var(--${s.color})` }}
              vectorEffect="non-scaling-stroke"
            />
            {s.values.map((v, i) => (
              <circle
                key={i}
                cx={x(i)}
                cy={y(v)}
                r={i === s.values.length - 1 ? 4 : 0}
                style={{ fill: `var(--${s.color})` }}
              >
                <title>{`${s.label} · ${labels[i] ?? ''} : ${fmtCompact(v)} FCFA`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">Mois</th>
            {series.map(s => (
              <th key={s.label} scope="col">
                {s.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={l}>
              <th scope="row">{l}</th>
              {series.map(s => (
                <td key={s.label}>{Math.round(s.values[i] ?? 0)} FCFA</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Mini-courbe sans axes, pour accompagner un indicateur. */
export function Sparkline({ values, color = 'chart-1' }: { values: number[]; color?: ChartColor }) {
  if (values.length < 2 || values.every(v => v === values[0])) {
    return <span aria-hidden className="bg-subtle block h-8 w-full rounded-md" />;
  }
  const W = 120;
  const H = 32;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => {
    const px = (i * W) / (values.length - 1);
    const py = H - 2 - ((v - min) / span) * (H - 4);
    return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`;
  });
  return (
    <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="h-8 w-full" preserveAspectRatio="none">
      <path
        d={pts.join(' ')}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        style={{ stroke: `var(--${color})` }}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export interface KpiTileProps {
  label: string;
  value: string;
  /** Variation par rapport à la période précédente, en pourcentage. */
  deltaPct?: number | null;
  deltaLabel?: string;
  spark?: number[];
  sparkColor?: ChartColor;
  hint?: ReactNode;
}

/** Indicateur : libellé, grand chiffre, variation écrite, mini-courbe. */
export function KpiTile({
  label,
  value,
  deltaPct,
  deltaLabel,
  spark,
  sparkColor,
  hint,
}: KpiTileProps) {
  const up = deltaPct != null && deltaPct > 0;
  const down = deltaPct != null && deltaPct < 0;
  return (
    <div className="border-hairline bg-surface flex min-w-0 flex-col gap-3 rounded-xl border p-4 sm:p-5">
      <p className="text-muted text-sm">{label}</p>
      <p className="font-display tabular text-ink text-xl leading-none font-semibold tracking-tight sm:text-2xl lg:text-[28px]">
        {value}
      </p>
      {deltaPct != null ? (
        <p className="text-xs">
          <span
            className={`font-semibold ${up ? 'text-success' : down ? 'text-danger' : 'text-muted'}`}
          >
            {up ? '▲ ' : down ? '▼ ' : ''}
            {`${deltaPct > 0 ? '+' : ''}${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(deltaPct)} %`}
          </span>{' '}
          <span className="text-muted">{deltaLabel ?? 'vs mois précédent'}</span>
        </p>
      ) : null}
      {spark ? <Sparkline values={spark} color={sparkColor} /> : null}
      {hint ? <p className="text-muted text-xs">{hint}</p> : null}
    </div>
  );
}

export interface RingPart {
  label: string;
  value: number;
  color: ChartColor | 'chart-3';
}

/** Anneau de répartition ; la légende écrit chaque valeur et sa part. */
export function RingChart({
  parts,
  ariaLabel,
  centerLabel,
}: {
  parts: RingPart[];
  ariaLabel: string;
  centerLabel: string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const R = 52;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative size-40 shrink-0">
        <svg
          role="img"
          aria-label={ariaLabel}
          viewBox="0 0 140 140"
          className="size-full -rotate-90"
        >
          <circle
            cx="70"
            cy="70"
            r={R}
            fill="none"
            strokeWidth={14}
            style={{ stroke: 'var(--chart-grid)' }}
          />
          {total > 0
            ? parts.map(p => {
                const len = (p.value / total) * C;
                const el = (
                  <circle
                    key={p.label}
                    cx="70"
                    cy="70"
                    r={R}
                    fill="none"
                    strokeWidth={14}
                    strokeDasharray={`${len} ${C - len}`}
                    strokeDashoffset={-offset}
                    style={{ stroke: `var(--${p.color})` }}
                  />
                );
                offset += len;
                return el;
              })
            : null}
        </svg>
        <div className="absolute inset-0 grid place-items-center text-center">
          <span className="text-muted text-xs">{centerLabel}</span>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-2 text-sm">
        {parts.map(p => (
          <li key={p.label} className="flex items-center justify-between gap-3">
            <span className="text-muted flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-sm"
                style={{ background: `var(--${p.color})` }}
              />
              <span className="truncate">{p.label}</span>
            </span>
            <span className="text-ink tabular shrink-0 font-medium">
              {new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(p.value)}{' '}
              <span className="text-muted text-xs">
                {total > 0 ? `· ${Math.round((p.value / total) * 100)} %` : ''}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface ColumnBarsProps {
  labels: string[];
  values: number[];
  ariaLabel: string;
  /** Valeur de l'étiquette sur la barre mise en avant (par défaut la dernière). */
  highlight?: number;
  highlightLabel?: string;
  hasHistory?: boolean;
  height?: number;
}

/** Colonnes verticales sur 12 mois : une barre en surbrillance avec son étiquette, les
 *  autres estompées. Chaque valeur est aussi donnée dans un tableau masqué. */
export function ColumnBars({
  labels,
  values,
  ariaLabel,
  highlight,
  highlightLabel,
  hasHistory = true,
  height = 240,
}: ColumnBarsProps) {
  if (!hasHistory || values.length === 0) {
    return (
      <div className="border-hairline text-muted flex h-40 items-center justify-center rounded-lg border border-dashed px-4 text-center text-sm">
        Historique insuffisant pour afficher la tendance.
      </div>
    );
  }
  const W = 640;
  const H = height;
  const PAD_T = 28;
  const PAD_B = 26;
  const innerH = H - PAD_T - PAD_B;
  const max = Math.max(1, ...values);
  const slot = W / values.length;
  const barW = Math.min(26, slot * 0.46);
  const hi = highlight ?? values.length - 1;
  const avg = values.reduce((s, v) => s + v, 0) / values.length;
  const yAvg = PAD_T + innerH - (avg / max) * innerH;

  return (
    <figure className="min-w-0">
      <svg
        role="img"
        aria-label={ariaLabel}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        style={{ height }}
      >
        <line
          x1={0}
          x2={W}
          y1={yAvg}
          y2={yAvg}
          strokeDasharray="4 5"
          strokeWidth={1}
          style={{ stroke: 'var(--chart-grid)' }}
          vectorEffect="non-scaling-stroke"
        />
        {values.map((v, i) => {
          const h = (v / max) * innerH;
          const x = i * slot + (slot - barW) / 2;
          const y = PAD_T + innerH - h;
          const isHi = i === hi;
          const labelCx = Math.min(Math.max(x + barW / 2, 56), W - 56);
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={Math.max(2, h)}
                rx={6}
                style={{ fill: 'var(--chart-1)', opacity: isHi ? 1 : 0.28 }}
              >
                <title>{`${labels[i] ?? ''} : ${fmtCompact(v)} FCFA`}</title>
              </rect>
              {isHi ? (
                <g>
                  <rect
                    x={labelCx - 52}
                    y={Math.max(0, y - 34)}
                    width={104}
                    height={24}
                    rx={6}
                    style={{ fill: 'var(--side-bg)' }}
                  />
                  <text
                    x={labelCx}
                    y={Math.max(16, y - 18)}
                    textAnchor="middle"
                    className="text-[12px] font-semibold"
                    style={{ fill: 'var(--side-fg)' }}
                  >
                    {highlightLabel ?? `${fmtCompact(v)} FCFA`}
                  </text>
                </g>
              ) : null}
              <text
                x={x + barW / 2}
                y={H - 8}
                textAnchor="middle"
                className="text-[11px]"
                style={{ fill: 'var(--muted)' }}
              >
                {labels[i] ?? ''}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <tbody>
          {values.map((v, i) => (
            <tr key={i}>
              <th scope="row">{labels[i]}</th>
              <td>{Math.round(v)} FCFA</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Mini-colonnes pour un indicateur (la dernière barre est en surbrillance). */
export function MiniBars({ values, tone = 'chart-1' }: { values: number[]; tone?: ChartColor }) {
  if (values.length === 0) return <span aria-hidden className="block h-10" />;
  const max = Math.max(1, ...values);
  return (
    <div aria-hidden className="flex h-10 items-end gap-1">
      {values.map((v, i) => (
        <span
          key={i}
          className="w-1.5 rounded-sm"
          style={{
            height: `${Math.max(8, (v / max) * 100)}%`,
            background: `var(--${tone})`,
            opacity: i === values.length - 1 ? 1 : 0.35,
          }}
        />
      ))}
    </div>
  );
}
