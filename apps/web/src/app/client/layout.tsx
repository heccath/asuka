'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { clearClientSession, getClientToken } from '../../lib/client-portal';

// Espace client (E6) : coquille légère avec accès protégé par le jeton client
// (ou le mode démo). Sans session → redirection /client/login.
export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const demo = typeof window !== 'undefined' ? window.localStorage.getItem('asuka_client_demo') === '1' : false;

  useEffect(() => {
    if (pathname === '/client/login') return;
    if (!getClientToken() && !demo) {
      router.replace('/client/login');
    }
  }, [demo, pathname, router]);

  if (pathname === '/client/login') {
    return <>{children}</>;
  }

  const nav = [
    { href: '/client/portefeuille', label: 'Portefeuille' },
    { href: '/client/simulateur', label: 'Simulateur' },
  ];

  return (
    <div className="min-h-screen bg-slate-900">
      <header className="border-b border-white/10 bg-slate-950">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-8">
            <Link href="/client/portefeuille" className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-600 text-sm font-bold text-white">
                A
              </span>
              <span className="text-sm font-semibold text-slate-100">Asuka Client</span>
            </Link>
            <nav className="flex items-center gap-1">
              {nav.map(item => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                    pathname.startsWith(item.href)
                      ? 'bg-primary-500/10 text-primary-300'
                      : 'text-slate-400 hover:bg-slate-900'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <button
            type="button"
            onClick={() => {
              clearClientSession();
              window.localStorage.removeItem('asuka_client_demo');
              router.replace('/client/login');
            }}
            className="text-sm font-medium text-slate-400 hover:text-slate-300"
          >
            Se déconnecter
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
