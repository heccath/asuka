// Graphiques du tableau de bord — SVG natif, sans dépendance chart.
// Style « Navy premium » : lignes de grille fines, chiffres tabulaires,
// tooltips natifs (title) pour l'accessibilité.

const fmtCompact = (n: number): string =>
  new Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 1 }).format(n);

export interface BarDatum {
  label: string;
  /** Première série (ex. encaissements). */
  a: number;
  /** Deuxième série (ex. échéances dues). */
  b: number;
}

export interface BarChartProps {
  data: BarDatum[];
  seriesA: string;
  seriesB: string;
  ariaLabel: string;
}

/** Graphique en barres groupées (2 séries) — encaissements vs échéances. */
export function BarChart({ data, seriesA, seriesB, ariaLabel }: BarChartProps) {
  const W = 600;
  const H = 240;
  const PAD_L = 52;
  const PAD_R = 12;
  const PAD_T = 12;
  const PAD_B = 30;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const max = Math.max(...data.flatMap(d => [d.a, d.b]));
  const ticks = 4;

  const slot = innerW / data.length;
  const barW = Math.min(14, (slot * 0.6) / 2);

  const y = (v: number): number => PAD_T + innerH - (v / max) * innerH;

  return (
    <figure className="min-w-0">
      <div className="mb-3 flex items-center justify-end gap-4 text-xs">
        <span className="flex items-center gap-1.5 text-slate-500">
          <span aria-hidden className="bg-primary-600 size-2.5 rounded-sm" />
          {seriesA}
        </span>
        <span className="flex items-center gap-1.5 text-slate-500">
          <span aria-hidden className="bg-slate-200 size-2.5 rounded-sm ring-1 ring-slate-300" />
          {seriesB}
        </span>
      </div>
      <svg
        role="img"
        aria-label={ariaLabel}
        className="w-full"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {/* Grille + graduations */}
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const v = (max / ticks) * i;
          const yy = y(v);
          return (
            <g key={i}>
              <line
                x1={PAD_L}
                x2={W - PAD_R}
                y1={yy}
                y2={yy}
                stroke="currentColor"
                className="text-slate-100"
                strokeWidth={1}
              />
              <text
                x={PAD_L - 8}
                y={yy + 3}
                textAnchor="end"
                className="fill-slate-400"
                fontSize={10}
              >
                {fmtCompact(v)}
              </text>
            </g>
          );
        })}

        {/* Barres groupées */}
        {data.map((d, i) => {
          const cx = PAD_L + slot * i + slot / 2;
          return (
            <g key={d.label}>
              <title>{`${d.label} — ${seriesA} : ${fmtCompact(d.a)} FCFA, ${seriesB} : ${fmtCompact(d.b)} FCFA`}</title>
              <rect
                x={cx - barW - 1.5}
                y={y(d.a)}
                width={barW}
                height={Math.max(0, H - PAD_B - y(d.a))}
                rx={3}
                className="fill-primary-600"
              />
              <rect
                x={cx + 1.5}
                y={y(d.b)}
                width={barW}
                height={Math.max(0, H - PAD_B - y(d.b))}
                rx={3}
                className="fill-slate-200"
              />
              <text
                x={cx}
                y={H - 8}
                textAnchor="middle"
                className="fill-slate-500"
                fontSize={10}
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

export interface DonutDatum {
  label: string;
  value: number;
  /** Couleur de segment (classe SVG fill). */
  colorClass: string;
}

export interface DonutChartProps {
  data: DonutDatum[];
  totalLabel: string;
  ariaLabel: string;
}

/** Graphique en anneau (répartition) — composition du portefeuille. */
export function DonutChart({ data, totalLabel, ariaLabel }: DonutChartProps) {
  const R = 76;
  const C = 2 * Math.PI * R;
  const total = data.reduce((s, d) => s + d.value, 0);
  const fmt = (n: number): string =>
    new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: 'XOF',
      maximumFractionDigits: 0,
    }).format(n);

  const { segments } = data.reduce<{
    segments: (DonutDatum & { pct: number; offset: number })[];
    acc: number;
  }>(
    (state, d) => {
      const frac = d.value / total;
      state.segments.push({ ...d, pct: frac * 100, offset: state.acc * C });
      state.acc += frac;
      return state;
    },
    { segments: [], acc: 0 }
  );
  return (
    <figure className="min-w-0">
      <svg
        role="img"
        aria-label={ariaLabel}
        className="mx-auto block"
        viewBox="0 0 200 200"
        width={168}
        height={168}
      >
        <circle cx={100} cy={100} r={R} className="fill-none stroke-slate-100" strokeWidth={26} />
        {segments.map(d => (
          <circle
            key={d.label}
            cx={100}
            cy={100}
            r={R}
            className={`fill-none ${d.colorClass}`}
            strokeWidth={26}
            strokeDasharray={`${d.pct * 0.01 * C} ${C}`}
            strokeDashoffset={-d.offset}
            transform="rotate(-90 100 100)"
          >
            <title>{`${d.label} — ${fmt(d.value)} (${d.pct.toFixed(1)} %)`}</title>
          </circle>
        ))}
        <text x={100} y={94} textAnchor="middle" className="fill-slate-500" fontSize={10}>
          {totalLabel}
        </text>
        <text
          x={100}
          y={116}
          textAnchor="middle"
          className="fill-slate-900 font-semibold tabular"
          fontSize={15}
        >
          {fmt(total)}
        </text>
      </svg>
      <ul className="mt-4 space-y-2">
        {segments.map(d => (
          <li key={d.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 text-slate-600">
              <span aria-hidden className={`size-2.5 rounded-full ${d.colorClass}`} />
              {d.label}
            </span>
            <span className="tabular font-medium text-slate-800">
              {fmt(d.value)}
              <span className="ml-2 text-xs text-slate-400">{d.pct.toFixed(0)} %</span>
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
