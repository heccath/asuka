// Période de calendrier (`?from=YYYY-MM-DD&to=YYYY-MM-DD`) : bornes inclusives,
// validées ici pour que les trois calendriers (crédit, tontine, épargne) refusent
// la même chose et ne puissent pas demander une fenêtre démesurée.
import { HttpError } from '../http-errors.js';

export const MAX_CALENDAR_SPAN_DAYS = 400;

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isValidDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export interface DateRange {
  from: string;
  to: string;
}

/** Valide la période demandée. Lève une 400 `bad_request` si elle est invalide. */
export function parseCalendarRange(from: unknown, to: unknown): DateRange {
  if (typeof from !== 'string' || typeof to !== 'string' || !isValidDay(from) || !isValidDay(to)) {
    throw new HttpError('from et to sont requis au format AAAA-MM-JJ.', 400, 'bad_request');
  }
  if (from > to) {
    throw new HttpError('from doit être antérieur ou égal à to.', 400, 'bad_request');
  }
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (span > MAX_CALENDAR_SPAN_DAYS) {
    throw new HttpError(
      `Période trop longue : ${MAX_CALENDAR_SPAN_DAYS} jours au maximum.`,
      400,
      'bad_request'
    );
  }
  return { from, to };
}
