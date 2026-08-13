import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import type { ReactNode } from 'react';

import './globals.css';

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  display: 'swap',
});

// Display « Navy premium » : titres, grands chiffres, marque (tokens.css).
const spaceGrotesk = Space_Grotesk({
  variable: '--font-display',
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
    <html lang="fr" className="h-full antialiased" data-scroll-behavior="smooth">
      <body
        className={`${inter.variable} ${spaceGrotesk.variable} min-h-full font-sans text-slate-900`}
      >
        {children}
      </body>
    </html>
  );
}
