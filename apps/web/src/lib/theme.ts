// Thème clair/sombre (asuka) — sans dépendance externe.
//
// Le thème vit dans l'attribut `data-theme` de <html> : le CSS de
// styles/tokens.css définit les rôles (--canvas, --surface, --ink…) pour
// `:root` (clair) et `[data-theme='dark']` (sombre). Les composants n'écrivent
// donc que des rôles (`bg-surface`, `text-ink`) et suivent le thème actif.
//
// Persistance : localStorage (choix explicite de l'utilisateur, prioritaire
// sur la préférence système). Défaut applicatif : SOMBRE.
//
// ⚠️ Le script anti-FOUC de app/layout.tsx DUPLIQUE volontairement la
// résolution ci-dessous : il doit s'exécuter avant le premier paint, donc
// avant que React hydrate. Toute modification ici doit être répercutée là-bas.
const STORAGE_KEY = 'asuka.theme';

export type Theme = 'light' | 'dark';

/** Thème par défaut de l'application (direction « Red/Noir » d'origine). */
export const DEFAULT_THEME: Theme = 'dark';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/** Thème persisté, ou le défaut si absent/invalide. SSR-safe. */
export function getStoredTheme(): Theme | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return isTheme(raw) ? raw : null;
}

/** Applique le thème au document et le persiste si l'utilisateur l'a choisi. */
export function applyTheme(theme: Theme, persist = true): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  // HeroUI v3 ne bascule sa palette sombre que via `.dark` ou
  // [data-theme='dark'] ; on garde les deux en cohérence.
  root.classList.toggle('dark', theme === 'dark');
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // localStorage indisponible (navigation privée, quota) — le thème
      // s'applique quand même pour la session courante.
    }
  }
}

/**
 * Script anti-FOUC — à inliner dans <head> AVANT le premier paint.
 * Résout le thème sans attendre React : évite le flash blanc quand
 * l'utilisateur a choisi le clair alors que le SSR rend du sombre.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${STORAGE_KEY}');if(t!=='light'&&t!=='dark'){t='${DEFAULT_THEME}';}var e=document.documentElement;e.setAttribute('data-theme',t);e.classList.toggle('dark',t==='dark');}catch(e){document.documentElement.setAttribute('data-theme','${DEFAULT_THEME}');}})();`;
