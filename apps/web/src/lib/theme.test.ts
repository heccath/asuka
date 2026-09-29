import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { applyTheme, DEFAULT_THEME, getStoredTheme, isTheme, THEME_INIT_SCRIPT } from './theme';

/**
 * Exécute le script anti-FOUC comme le navigateur le fait dans <head>.
 * On passe par une balise <script> plutôt que `new Function` : c'est le vrai
 * chemin d'exécution, et ESLint refuse le constructeur de fonction
 * (@typescript-eslint/no-implied-eval).
 */
function runInitScript(): void {
  const el = document.createElement('script');
  el.textContent = THEME_INIT_SCRIPT;
  document.head.appendChild(el);
  el.remove();
}

describe('theme', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('dark');
    window.localStorage.clear();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it('a pour défaut le thème sombre', () => {
    expect(DEFAULT_THEME).toBe('dark');
  });

  it('valide les deux thèmes', () => {
    expect(isTheme('light')).toBe(true);
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('sombre')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  it('lit le thème persisté, null si absent ou invalide', () => {
    expect(getStoredTheme()).toBeNull();
    window.localStorage.setItem('asuka.theme', 'light');
    expect(getStoredTheme()).toBe('light');
    window.localStorage.setItem('asuka.theme', 'nimporte-quoi');
    expect(getStoredTheme()).toBeNull();
  });

  it('applique le thème et le persiste', () => {
    applyTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    // HeroUI ne bascule sa palette sombre que via .dark — doit rester cohérent
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(getStoredTheme()).toBe('light');

    applyTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(getStoredTheme()).toBe('dark');
  });

  it("n'écrit pas dans le localStorage si persist=false", () => {
    applyTheme('light', false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(getStoredTheme()).toBeNull();
  });

  it('le script anti-FOUC résout la même clé et pose aussi .dark', () => {
    // Le script est inliné dans <head> : il doit rester cohérent avec
    // applyTheme(), sinon flash de thème au chargement.
    expect(THEME_INIT_SCRIPT).toContain("localStorage.getItem('asuka.theme')");
    expect(THEME_INIT_SCRIPT).toContain(DEFAULT_THEME);
    expect(THEME_INIT_SCRIPT).toContain('setAttribute');
    expect(THEME_INIT_SCRIPT).toContain("classList.toggle('dark'");

    // Exécution réelle dans le DOM, comme le navigateur le fera dans <head>
    // (pas de `new Function` : ESLint no-implied-eval, et l'injection <script>
    // reproduit réellement le chemin d'exécution du navigateur).
    window.localStorage.setItem('asuka.theme', 'light');
    runInitScript();
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it("le script est déterministe (sinon l'hydratation diverge)", () => {
    // Deux rendus successifs doivent donner le même résultat : pas d'aléa,
    // pas d'accès réseau, pas de Date.now() — sinon divergence à chaque
    // rechargement (React compare le HTML serveur au DOM client).
    const run = () => {
      document.documentElement.removeAttribute('data-theme');
      runInitScript();
      return document.documentElement.getAttribute('data-theme');
    };
    expect(run()).toBe(DEFAULT_THEME);
    expect(run()).toBe(run());
  });
});
