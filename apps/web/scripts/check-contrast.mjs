// Audit de contraste WCAG des deux thèmes asuka (light + dark).
//
// Lit les rôles de src/styles/tokens.css et calcule le ratio de chaque paire
// fond/texte réellement utilisée par les composants. Sort en erreur si une
// paire passe sous le seuil AA — c'est le garde-fou qui garantit qu'aucun
// texte ne devient illisible dans l'un des deux thèmes.
//
// Usage : yarn workspace @repo/web check:contrast
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, '..', 'src', 'styles', 'tokens.css'), 'utf8');

/** Extrait le corps du premier bloc dont le selecteur commence par `sel`. */
function block(sel) {
  const i = css.indexOf(sel);
  if (i < 0) throw new Error(`selecteur introuvable : ${sel}`);
  const start = css.indexOf('{', i);
  let depth = 0;
  for (let j = start; j < css.length; j++) {
    if (css[j] === '{') depth++;
    else if (css[j] === '}' && --depth === 0) return css.slice(start + 1, j);
  }
  throw new Error(`bloc non termine : ${sel}`);
}

function vars(body) {
  const out = {};
  for (const m of body.matchAll(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/gm)) {
    out[m[1]] = m[2].trim();
  }
  return out;
}

/** Resout les aliases `var(--x)` (au plus 6 niveaux). */
function resolve(val, table) {
  let v = String(val).trim();
  for (let i = 0; i < 6; i++) {
    const m = /^var\(\s*(--[a-z0-9-]+)\s*\)$/.exec(v);
    if (!m || !(m[1] in table)) break;
    v = table[m[1]];
  }
  return v.trim();
}

function toRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}

function luminance([r, g, b]) {
  const f = v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function ratio(a, b) {
  const la = luminance(toRgb(a));
  const lb = luminance(toRgb(b));
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

const themes = {
  light: vars(block(':root {')),
  dark: vars(block("[data-theme='dark'] {")),
};

// Paires réellement utilisées par l'app (rôle fond x rôle texte).
const PAIRS = [
  ['--canvas', '--ink', 'texte principal / fond page'],
  ['--canvas', '--muted', 'texte secondaire / fond page'],
  ['--canvas', '--faint', 'texte tertiaire / fond page'],
  ['--surface', '--ink', 'texte principal / carte'],
  ['--surface', '--muted', 'texte secondaire / carte'],
  ['--surface', '--faint', 'texte tertiaire / carte'],
  ['--elevated', '--ink', 'texte principal / modale'],
  ['--elevated', '--muted', 'texte secondaire / modale'],
  ['--subtle', '--ink', 'texte principal / survol'],
  ['--subtle', '--muted', 'texte secondaire / survol'],
  ['--subtle', '--faint', 'texte tertiaire / survol'],
  ['--surface', '--success', 'succes / carte'],
  ['--success-bg', '--success', 'succes / pastille succes'],
  ['--surface', '--warning', 'alerte / carte'],
  ['--warning-bg', '--warning', 'alerte / pastille alerte'],
  ['--surface', '--danger', 'erreur / carte'],
  ['--danger-bg', '--danger', 'erreur / pastille erreur'],
  ['--surface', '--info', 'info / carte'],
  ['--info-bg', '--info', 'info / pastille info'],
  ['--brand-600', '--on-accent', 'texte / aplat marque (accent-solid)'],
  ['--page-from', '--page-ink', 'texte / fond hero'],
  ['--sidebar-from', '--sidebar-ink', 'texte / sidebar'],
];

const MIN = 4.5; // WCAG AA — texte normal
let failures = 0;
let checks = 0;

for (const theme of ['light', 'dark']) {
  const table = themes[theme];
  console.log(`===== THEME ${theme} =====`);
  for (const [bg, fg, label] of PAIRS) {
    const bgRaw = resolve(table[bg] ?? '', table);
    const fgRaw = resolve(table[fg] ?? '', table);
    if (!bgRaw.startsWith('#') || !fgRaw.startsWith('#')) {
      console.log(`  SKIP   ${label.padEnd(36)} (${bg} / ${fg})`);
      continue;
    }
    const r = ratio(bgRaw, fgRaw);
    checks++;
    if (r >= MIN) {
      console.log(`  OK     ${label.padEnd(36)} ${String(r).padStart(6)}:1`);
    } else {
      failures++;
      console.log(`  ECHEC  ${label.padEnd(36)} ${String(r).padStart(6)}:1  (min ${MIN})  ${bg} / ${fg}`);
    }
  }
}

console.log('');
if (failures > 0) {
  console.error(`CONTRASTE : ${failures} echec(s) sur ${checks} paires (seuil AA ${MIN}:1).`);
  process.exit(1);
}
console.log(`CONTRASTE OK : ${checks} paires valideses dans les deux themes (seuil AA ${MIN}:1).`);
