'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';

import { ThemeToggle } from '../../components/layout/ThemeToggle';
import { clientLogout, getClientToken } from '../../lib/client-portal';

// Espace client (E6) : coquille légère avec accès protégé par le jeton client
// (ou le mode démo). Sans session → redirection /client/login.
export default function ClientLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const demo =
    typeof window !== 'undefined'
      ? window.localStorage.getItem('asuka_client_demo') === '1'
      : false;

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
    <div className="bg-canvas min-h-screen">
      <header className="border-hairline bg-surface border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex items-center gap-8">
            <Link href="/client/portefeuille" className="flex items-center gap-2">
              <span className="bg-accent-solid text-on-accent flex h-7 w-7 items-center justify-center rounded-lg text-sm font-bold">
                A
              </span>
              <span className="text-ink text-sm font-semibold">Asuka Client</span>
            </Link>
            <nav className="flex items-center gap-1">
              {nav.map(item => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                    pathname.startsWith(item.href)
                      ? 'bg-accent-soft text-accent-hover'
                      : 'text-muted hover:bg-elevated'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => {
                void clientLogout().finally(() => {
                  window.localStorage.removeItem('asuka_client_demo');
                  router.replace('/client/login');
                });
              }}
              className="text-muted hover:text-ink text-sm font-medium"
            >
              Se déconnecter
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
    </div>
  );
}
