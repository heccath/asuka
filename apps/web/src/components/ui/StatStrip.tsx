'use client';

export interface StatStripItem {
  label: string;
  value: string;
  /** Unité affichée à côté du chiffre (ex. FCFA). Passe à la ligne si l'espace manque. */
  unit?: string;
  hint?: string;
  /** `alert` colore le chiffre : à réserver à un seuil réellement dépassé. */
  tone?: 'default' | 'alert';
}

export interface StatStripProps {
  items: StatStripItem[];
  ariaLabel: string;
}

/** Bandeau d'indicateurs — un seul panneau cloisonné par des filets, au lieu de
 *  quatre cartes identiques (modèle Stripe Dashboard). 2 colonnes en mobile,
 *  4 en large ; les filets sont tracés par `gap-px` sur fond `hairline`, ils
 *  suivent donc n'importe quel retour à la ligne. */
export function StatStrip({ items, ariaLabel }: StatStripProps) {
  return (
    <section
      aria-label={ariaLabel}
      className="border-hairline bg-hairline grid grid-cols-2 gap-px overflow-hidden rounded-xl border lg:grid-cols-4"
    >
      {items.map(item => (
        <div key={item.label} className="bg-surface min-w-0 p-4 sm:p-5">
          <p className="text-muted text-sm">{item.label}</p>
          <p
            className={`font-display tabular mt-2 flex flex-wrap items-baseline gap-x-1.5 text-2xl leading-tight font-semibold tracking-tight sm:text-[28px] ${
              item.tone === 'alert' ? 'text-danger' : 'text-ink'
            }`}
          >
            {item.value}
            {item.unit ? (
              <span className="text-muted text-sm font-medium tracking-normal">{item.unit}</span>
            ) : null}
          </p>
          {item.hint ? <p className="text-muted mt-1.5 text-xs">{item.hint}</p> : null}
        </div>
      ))}
    </section>
  );
}
