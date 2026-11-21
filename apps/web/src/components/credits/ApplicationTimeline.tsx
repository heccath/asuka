'use client';

import type { ApplicationEvent } from '../../lib/credits';

import { EVENT_LABEL, STATUS_LABEL, describeEvent, fmtDateTime } from './format';

/** Frise datée des étapes d'une demande : qui, quand, quoi, avec le commentaire saisi. */
export function ApplicationTimeline({ events }: { events: ApplicationEvent[] }) {
  if (events.length === 0) {
    return <p className="text-muted text-sm">Aucune étape enregistrée.</p>;
  }
  return (
    <ol aria-label="Historique de la demande" className="border-hairline relative ml-2 border-l">
      {events.map(e => {
        const detail = describeEvent(e.kind, e.payload);
        const tone =
          e.kind === 'annulee' || (e.kind === 'decision' && e.toStatus === 'refusee')
            ? 'bg-danger'
            : e.kind === 'complements_fournis' || e.toStatus === 'complements'
              ? 'bg-warning'
              : 'bg-accent-solid';
        return (
          <li key={e.id} className="relative pb-5 pl-5 last:pb-0">
            <span
              aria-hidden
              className={`absolute top-1.5 -left-[5px] size-2.5 rounded-full ${tone}`}
            />
            <p className="text-ink text-sm font-medium">{EVENT_LABEL[e.kind] ?? e.kind}</p>
            <p className="text-muted text-xs">
              {fmtDateTime(e.createdAt)}
              {e.actorName ? ` · ${e.actorName}` : ''}
              {e.toStatus && e.fromStatus !== e.toStatus
                ? ` · ${STATUS_LABEL[e.toStatus] ?? e.toStatus}`
                : ''}
            </p>
            {detail ? <p className="text-ink mt-0.5 text-sm">{detail}</p> : null}
            {e.comment ? <p className="text-muted mt-0.5 text-sm italic">« {e.comment} »</p> : null}
          </li>
        );
      })}
    </ol>
  );
}
