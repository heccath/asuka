// Rosette de guillochis — le motif de sécurité des billets, signature visuelle
// d'Asuka. Une seule courbe ondulée est définie, puis réutilisée par rotation
// et réduction progressive : l'enveloppe de ces copies dessine la rosette.
// Composant pur (pas d'état) : le tracé est calculé une fois, rendu côté serveur.

interface RosetteProps {
  /** Couleur des filets (hérite de currentColor par défaut). */
  className?: string;
  /** Lobes de la courbe de base. */
  lobes?: number;
  /** Nombre de copies : plus il est grand, plus la trame est dense. */
  density?: number;
  /** Identifiant des <defs>, unique par page si plusieurs rosettes coexistent. */
  id?: string;
}

const POINTS = 360;

function ringPath(radius: number, lobes: number, amplitude: number): string {
  let d = '';
  for (let i = 0; i <= POINTS; i++) {
    const t = (i / POINTS) * Math.PI * 2;
    const r = radius * (1 + amplitude * Math.sin(lobes * t));
    const x = (r * Math.cos(t)).toFixed(1);
    const y = (r * Math.sin(t)).toFixed(1);
    d += `${i === 0 ? 'M' : 'L'}${x} ${y}`;
  }
  return `${d}Z`;
}

export function Rosette({
  className = '',
  lobes = 14,
  density = 54,
  id = 'rosette',
}: RosetteProps) {
  const outer = ringPath(470, lobes, 0.085);
  const inner = ringPath(300, lobes - 4, 0.12);
  // La courbe se répète tous les 360/lobes degrés : on étale les copies sur
  // exactement une période pour obtenir une trame continue et fermée.
  const step = 360 / lobes / density;

  return (
    <svg
      aria-hidden
      focusable="false"
      viewBox="-500 -500 1000 1000"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth={0.7}
    >
      <defs>
        <path id={`${id}-outer`} d={outer} vectorEffect="non-scaling-stroke" />
        <path id={`${id}-inner`} d={inner} vectorEffect="non-scaling-stroke" />
      </defs>
      {Array.from({ length: density }, (_, i) => (
        <use
          key={`o${i}`}
          href={`#${id}-outer`}
          transform={`rotate(${(i * step).toFixed(3)})`}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {Array.from({ length: density }, (_, i) => (
        <use
          key={`i${i}`}
          href={`#${id}-inner`}
          transform={`rotate(${(-i * step * 1.4).toFixed(3)}) scale(${(1 - i * 0.0016).toFixed(4)})`}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      <circle r={96} vectorEffect="non-scaling-stroke" />
      <circle r={64} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
