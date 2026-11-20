'use client';

import { useCallback, useSyncExternalStore } from 'react';

import { applyTheme, DEFAULT_THEME, type Theme } from '../../lib/theme';

const LABELS: Record<Theme, { label: string; hint: string }> = {
  dark: { label: 'Thème sombre', hint: 'Passer au thème clair' },
  light: { label: 'Thème clair', hint: 'Passer au thème sombre' },
};

/* Le thème est un état EXTERNE au React (attribut data-theme de <html>).
   useSyncExternalStore est le bon outil : il lit l'état réel au rendu et
   n'exige pas de setState dans un effet (règle react-hooks/set-state-in-effect).
   getServerSnapshot renvoie le défaut : le SSR rend toujours le thème sombre,
   le script anti-FOUC de layout.tsx corrige la première peinture. */
function subscribe(onChange: () => void): () => void {
  window.addEventListener('asuka:theme-change', onChange);
  return () => window.removeEventListener('asuka:theme-change', onChange);
}

function getSnapshot(): Theme {
  const current = document.documentElement.getAttribute('data-theme');
  return current === 'light' ? 'light' : 'dark';
}

function getServerSnapshot(): Theme {
  return DEFAULT_THEME;
}

/**
 * Bascule clair/sombre. Le thème actif est porté par `data-theme` sur <html>
 * (cf. lib/theme.ts) ; ce composant ne fait que le poser et le persister.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const toggle = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    // Notifie les autres éventuels abonnés (ex. plusieurs toggles affichés).
    window.dispatchEvent(new Event('asuka:theme-change'));
  }, [theme]);

  const active = LABELS[theme];

  return (
    <button
      type="button"
      onClick={toggle}
      // Avant hydratation : ni aria-pressed faux ni libellé incohérent avec
      // l'icône — on expose seulement le nom du contrôle.
      aria-label={mounted ? active.hint : 'Changer de thème'}
      aria-pressed={mounted ? theme === 'dark' : undefined}
      title={mounted ? active.hint : undefined}
      className="hover:bg-subtle text-muted grid size-9 shrink-0 place-items-center rounded-lg transition-colors"
    >
      {/* Icône de l thème NON actif (l'action) : le label porte le thème
          courant, l'icône montre ce qu'on obtient au clic. */}
      {theme === 'dark' ? (
        <svg aria-hidden className="size-5" viewBox="0 0 24 24" fill="currentColor">
          {/* Soleil — passer en clair */}
          <path d="M12 17a5 5 0 1 1 0-10 5 5 0 0 1 0 10Zm0-14a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0V4a1 1 0 0 1 1-1Zm0 16a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1ZM3 12a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2H4a1 1 0 0 1-1-1Zm16 0a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2h-1a1 1 0 0 1-1-1ZM5.64 5.64a1 1 0 0 1 1.41 0l.7.7a1 1 0 0 1-1.41 1.42l-.7-.7a1 1 0 0 1 0-1.42Zm10.51 10.51a1 1 0 0 1 1.41 0l.7.7a1 1 0 0 1-1.41 1.42l-.7-.7a1 1 0 0 1 0-1.42Zm2.12-10.51a1 1 0 0 1 0 1.42l-.7.7a1 1 0 0 1-1.41-1.42l.7-.7a1 1 0 0 1 1.41 0ZM7.75 16.89a1 1 0 0 1 0 1.42l-.7.7a1 1 0 0 1-1.41-1.42l.7-.7a1 1 0 0 1 1.41 0Z" />
        </svg>
      ) : (
        <svg aria-hidden className="size-5" viewBox="0 0 24 24" fill="currentColor">
          {/* Lune — passer en sombre */}
          <path d="M21.64 13a1 1 0 0 0-1.05-.14 8.05 8.05 0 0 1-3.37.73 8.15 8.15 0 0 1-8.14-8.1 8.59 8.59 0 0 1 .25-2A1 1 0 0 0 8 2.36a10.14 10.14 0 1 0 14 11.69 1 1 0 0 0-.36-.05Z" />
        </svg>
      )}
    </button>
  );
}
