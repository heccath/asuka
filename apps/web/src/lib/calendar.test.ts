import { describe, expect, it } from 'vitest';

import { groupByDay, monthBounds, monthGrid, monthTitle, shiftMonth } from './calendar';

describe('monthBounds', () => {
  it('donne le premier et le dernier jour du mois, bornes incluses', () => {
    expect(monthBounds(2026, 10)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(monthBounds(2028, 1)).toEqual({ from: '2028-02-01', to: '2028-02-29' }); // année bissextile
  });
});

describe('shiftMonth', () => {
  it('passe d’une année à l’autre dans les deux sens', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 });
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 });
    expect(shiftMonth(2026, 10, 1)).toEqual({ year: 2026, month: 11 });
  });
});

describe('monthGrid', () => {
  it('fait des semaines complètes de 7 jours, commençant le lundi', () => {
    const weeks = monthGrid(2026, 10);
    expect(weeks.every(w => w.length === 7)).toBe(true);
    // Le premier jour de la grille est un lundi.
    const first = new Date(`${weeks[0][0].date}T00:00:00Z`);
    expect(first.getUTCDay()).toBe(1);
  });

  it('contient chaque jour du mois une seule fois, et seulement ceux-là marqués dans le mois', () => {
    const cells = monthGrid(2026, 10).flat();
    const inMonth = cells.filter(c => c.inMonth).map(c => c.date);
    expect(inMonth).toHaveLength(30);
    expect(new Set(inMonth).size).toBe(30);
    expect(inMonth[0]).toBe('2026-11-01');
    expect(inMonth[29]).toBe('2026-11-30');
    expect(
      cells
        .filter(c => !c.inMonth)
        .every(
          c => !c.date.startsWith('2026-11-') || c.date < '2026-11-01' || c.date > '2026-11-30'
        )
    ).toBe(true);
  });
});

describe('groupByDay', () => {
  it('regroupe les éléments par jour', () => {
    const map = groupByDay(
      [
        { id: 'a', date: '2026-11-22' },
        { id: 'b', date: '2026-11-22' },
        { id: 'c', date: '2026-12-01' },
      ],
      e => e.date
    );
    expect(map.get('2026-11-22')?.map(e => e.id)).toEqual(['a', 'b']);
    expect(map.get('2026-12-01')?.map(e => e.id)).toEqual(['c']);
    expect(map.get('2026-11-23')).toBeUndefined();
  });
});

describe('monthTitle', () => {
  it('écrit le mois en français', () => {
    expect(monthTitle(2026, 10)).toBe('novembre 2026');
  });
});
