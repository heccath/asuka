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

// --- Marque opérateur (phase 10, D10e) -------------------------------------
//
// tokens.css documente l'intention « white-label sans code : surchargez
// --brand-* sur n'importe quel conteneur » mais rien ne posait ces variables
// à l'exécution (constat decisions-phase10.md). `applyBrandColor()` génère
// une rampe --brand-{50..950} + --brand-soft à partir de la SEULE couleur
// que l'opérateur choisit (`operator.primary_color`, /bo/parametrage) et la
// pose en inline sur <html> — elle prime alors sur les valeurs de
// tokens.css sans y toucher. Portée volontairement limitée : pas de calcul
// de contraste WCAG garanti pour une teinte arbitraire (impossible en
// général) — seule une rampe de luminosité plausible, cohérente avec la
// forme de la rampe par défaut.
const BRAND_STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
/** Courbe de luminosité (%) par palier — indépendante de la teinte choisie. */
const BRAND_LIGHTNESS: Record<(typeof BRAND_STEPS)[number], number> = {
  50: 95,
  100: 89,
  200: 79,
  300: 68,
  400: 56,
  500: 45,
  600: 37,
  700: 30,
  800: 24,
  900: 18,
  950: 12,
};

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = HEX_RE.exec(hex.trim());
  if (!m) return null;
  let v = m[1];
  if (v.length === 3) {
    v = v
      .split('')
      .map(c => c + c)
      .join('');
  }
  const r = parseInt(v.slice(0, 2), 16) / 255;
  const g = parseInt(v.slice(2, 4), 16) / 255;
  const b = parseInt(v.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  switch (max) {
    case r:
      h = ((g - b) / d) % 6;
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    default:
      h = (r - g) / d + 4;
  }
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: s * 100, l: l * 100 };
}

function hslToHex(h: number, s: number, l: number): string {
  const sN = Math.min(100, Math.max(0, s)) / 100;
  const lN = Math.min(100, Math.max(0, l)) / 100;
  const c = (1 - Math.abs(2 * lN - 1)) * sN;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lN - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toByte = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

/** Saturation par palier : atténuée aux extrêmes clairs pour éviter un pastel criard. */
function brandSaturation(step: number, baseS: number): number {
  if (step <= 50) return Math.min(baseS * 0.5, 40);
  if (step <= 100) return Math.min(baseS * 0.65, 55);
  return baseS;
}

/** Rampe `--brand-50` → `--brand-950` + `--brand-soft` dérivée d'une couleur hex unique. */
export function generateBrandRamp(hex: string): Record<string, string> | null {
  const hsl = hexToHsl(hex);
  if (!hsl) return null;
  const ramp: Record<string, string> = {};
  for (const step of BRAND_STEPS) {
    ramp[String(step)] = hslToHex(hsl.h, brandSaturation(step, hsl.s), BRAND_LIGHTNESS[step]);
  }
  ramp.soft = hslToHex(hsl.h, brandSaturation(100, hsl.s), 86);
  return ramp;
}

/**
 * Applique (ou retire, si `hex` est vide/invalide) la marque opérateur sur
 * <html> : surcharge inline des `--brand-*`, qui prime sur tokens.css sans
 * le modifier. SSR-safe (no-op hors navigateur).
 */
export function applyBrandColor(hex: string | null | undefined): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const ramp = hex ? generateBrandRamp(hex) : null;
  if (!ramp) {
    for (const step of BRAND_STEPS) root.style.removeProperty(`--brand-${step}`);
    root.style.removeProperty('--brand-soft');
    return;
  }
  for (const step of BRAND_STEPS) root.style.setProperty(`--brand-${step}`, ramp[String(step)]);
  root.style.setProperty('--brand-soft', ramp.soft);
}
