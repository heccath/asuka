import { describe, expect, it } from 'vitest';

import { MAX_CALENDAR_SPAN_DAYS, parseCalendarRange } from './date-range.js';

describe('parseCalendarRange', () => {
  it('accepte une période valide, bornes incluses', () => {
    expect(parseCalendarRange('2026-11-01', '2026-11-30')).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
    expect(parseCalendarRange('2026-11-22', '2026-11-22')).toEqual({
      from: '2026-11-22',
      to: '2026-11-22',
    });
  });

  it('refuse les paramètres absents ou mal formés', () => {
    expect(() => parseCalendarRange(undefined, '2026-11-30')).toThrow(/AAAA-MM-JJ/);
    expect(() => parseCalendarRange('2026-11-01', 'demain')).toThrow(/AAAA-MM-JJ/);
    expect(() => parseCalendarRange('2026/11/01', '2026-11-30')).toThrow(/AAAA-MM-JJ/);
  });

  it('refuse une date inexistante (30 février)', () => {
    expect(() => parseCalendarRange('2026-02-30', '2026-03-01')).toThrow(/AAAA-MM-JJ/);
  });

  it('refuse une période inversée', () => {
    expect(() => parseCalendarRange('2026-12-01', '2026-11-01')).toThrow(/antérieur/);
  });

  it('refuse une période au-delà de la borne', () => {
    expect(() => parseCalendarRange('2025-01-01', '2026-12-31')).toThrow(
      new RegExp(`${MAX_CALENDAR_SPAN_DAYS} jours`)
    );
  });
});
