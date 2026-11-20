import type { Metadata } from 'next';
import { Bricolage_Grotesque, Public_Sans } from 'next/font/google';
import type { ReactNode } from 'react';

import { THEME_INIT_SCRIPT } from '../lib/theme';

import './globals.css';

// Titres : Bricolage Grotesque (grotesque à caractère). Texte et chiffres :
// Public Sans, lisible en petit corps et à chiffres tabulaires.
const title = Bricolage_Grotesque({
  variable: '--font-title',
  subsets: ['latin'],
  display: 'swap',
});

const body = Public_Sans({
  variable: '--font-body',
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

/**
 * L'application est un dashboard protégé par session : le contenu dépend du
 * jeton et du périmètre de consultation. Aucune page n'a donc vocation à être
 * prérendue statiquement.
 *
 * Sans cela, `next build` échoue au prerender sur « /_global-error » avec
 * `TypeError: Cannot read properties of null (reading 'useContext')` : les
 * pages utilisent des hooks de navigation App Router (useRouter, usePathname)
 * qui n'ont pas de contexte hors d'un rendu de requête. Le rendu dynamique
 * rend le build vert sans toucher au code des pages.
 */
export const dynamic = 'force-dynamic';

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
      <body className={`${title.variable} ${body.variable} bg-canvas text-ink min-h-full`}>
        {children}
      </body>
    </html>
  );
}
