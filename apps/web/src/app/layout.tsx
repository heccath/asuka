import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import type { ReactNode } from 'react';

import { THEME_INIT_SCRIPT } from '../lib/theme';

import './globals.css';

const manrope = Manrope({
  variable: '--font-sans',
  subsets: ['latin'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'Asuka — Plateforme de microfinance',
    template: '%s · Asuka',
  },
  description:
    'Plateforme multi-opérateur de microfinance : clients, crédits, épargne, tontines, caisse et comptabilité.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // `suppressHydrationWarning` : le script anti-FOUC ci-dessous écrit
    // `data-theme` / `.dark` sur <html> AVANT que React n'hydrate (c'est
    // indispensable pour éviter le flash au premier paint). React compare
    // alors son HTML serveur au DOM réel, voit une divergence, et prévient
    // — alors que le DOM est le bon. L'attribut désactive uniquement ce
    // contrôle sur cet élément, le reste de l'arbre reste vérifié.
    <html
      lang="fr"
      data-theme="dark"
      className="dark h-full antialiased"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        {/* Script anti-FOUC inline + bloquant : résout le thème avant le premier
            paint, sinon un utilisateur en mode clair verrait un flash sombre
            au chargement. Duplique volontairement THEME_INIT_SCRIPT (lib/theme.ts),
            qui ne peut pas s'exécuter ici (le module est chargé après le paint). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      {/* `starfield` : fond étoilé animé — appliqué UNIQUEMENT en thème sombre
          (cf. tokens.css, sélecteur [data-theme='dark'] .starfield). En clair,
          les étoiles blanches seraient invisibles sur le fond clair. */}
      <body className={`${manrope.variable} starfield bg-canvas text-ink min-h-full`}>
        {children}
      </body>
    </html>
  );
}
