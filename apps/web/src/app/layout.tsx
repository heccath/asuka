import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import type { ReactNode } from 'react';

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
    <html lang="fr" className="dark h-full antialiased" data-scroll-behavior="smooth">
      <body className={`${manrope.variable} starfield min-h-full bg-[#050810] text-slate-100`}>
        {children}
      </body>
    </html>
  );
}
