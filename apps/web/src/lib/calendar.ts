// Logique de calendrier mensuel (sans dépendance, sans fuseau : tout en UTC sur des
// dates « AAAA-MM-JJ »). Sert aux calendriers crédit, tontine et épargne.

export interface CalendarCell {
  /** « AAAA-MM-JJ » */
  date: string;
  day: number;
  inMonth: boolean;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** « AAAA-MM-JJ » pour une date UTC. */
export function isoDay(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Premier et dernier jour (inclusifs) du mois. `month` est 0-11. */
export function monthBounds(year: number, month: number): { from: string; to: string } {
  const first = new Date(Date.UTC(year, month, 1));
  const last = new Date(Date.UTC(year, month + 1, 0));
  return { from: isoDay(first), to: isoDay(last) };
}

/** Décale d'un nombre de mois (négatif accepté). */
export function shiftMonth(
  year: number,
  month: number,
  delta: number
): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

/**
 * Grille du mois, semaines commençant le lundi. Chaque semaine fait 7 cellules ;
 * les jours hors du mois sont présents (inMonth=false) pour compléter les semaines.
 */
export function monthGrid(year: number, month: number): CalendarCell[][] {
  const first = new Date(Date.UTC(year, month, 1));
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // getUTCDay : 0 = dimanche. On veut lundi = 0.
  const offset = (first.getUTCDay() + 6) % 7;
  const cells: CalendarCell[] = [];
  for (let i = offset; i > 0; i--) {
    const d = new Date(Date.UTC(year, month, 1 - i));
    cells.push({ date: isoDay(d), day: d.getUTCDate(), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const d = new Date(Date.UTC(year, month, day));
    cells.push({ date: isoDay(d), day, inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1];
    const d = new Date(`${last.date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    cells.push({ date: isoDay(d), day: d.getUTCDate(), inMonth: false });
  }
  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** Regroupe des éléments par jour « AAAA-MM-JJ ». */
export function groupByDay<T>(items: T[], dateOf: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = dateOf(item);
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return map;
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** « novembre 2026 ». */
export function monthTitle(year: number, month: number): string {
  return `${MONTHS[month]} ${year}`;
}

export const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
