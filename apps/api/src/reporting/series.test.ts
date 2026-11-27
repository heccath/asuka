// Séries mensuelles du tableau de bord : mois civils (passage d'année compris), douze
// points sans trou, et forme de la réponse sur la base réelle.
import { describe, expect, it } from 'vitest';

import { lastMonths, monthlySeries } from './series.js';

describe('lastMonths', () => {
  it('renvoie les mois civils se terminant au mois courant, en ordre croissant', () => {
    expect(lastMonths(new Date(Date.UTC(2026, 10, 22)), 3)).toEqual([
      '2026-09-01',
      '2026-10-01',
      '2026-11-01',
    ]);
  });

  it('franchit le changement d’année sans sauter de mois', () => {
    expect(lastMonths(new Date(Date.UTC(2027, 1, 5)), 4)).toEqual([
      '2026-11-01',
      '2026-12-01',
      '2027-01-01',
      '2027-02-01',
    ]);
  });
});

describe('monthlySeries', () => {
  it('renvoie exactement 12 mois, chacun avec ses trois séries numériques', async () => {
    const r = await monthlySeries(new Date(Date.UTC(2026, 10, 22)));
    expect(r.months).toHaveLength(12);
    expect(r.months[11].month).toBe('2026-11-01');
    for (const p of r.months) {
      expect(typeof p.decaisse).toBe('number');
      expect(typeof p.rembourse).toBe('number');
      expect(typeof p.epargneNette).toBe('number');
    }
    expect(typeof r.hasHistory).toBe('boolean');
  });
});
