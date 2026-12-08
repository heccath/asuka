// Agent de test : pour chaque rôle RBAC, se connecte au dashboard et parcourt
// TOUTES les routes /bo, en relevant erreurs console, erreurs réseau API,
// erreurs React et état visuel (écran vide / erreur).
// Usage : yarn workspace @asuka/e2e node agents/role-audit.mjs [roleCode...]
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const API = process.env.API_URL ?? 'http://localhost:4004';
const WEB = process.env.WEB_URL ?? 'http://localhost:3004';
const PASSWORD = 'Asuka2026!';
const OUT = 'agents/out';

// Toutes les routes du back-office (menu MENU_DEFINITION + routes hors menu).
const ROUTES = [
  '/bo',
  '/bo/agences',
  '/bo/parametrage',
  '/bo/portail',
  '/bo/utilisateurs',
  '/bo/roles',
  '/bo/profils',
  '/bo/prospects',
  '/bo/clients',
  '/bo/clients/nouveau',
  '/bo/demandes',
  '/bo/credits',
  '/bo/remboursements',
  '/bo/groupes',
  '/bo/tontines',
  '/bo/epargne',
  '/bo/caisse',
  '/bo/recouvrement',
  '/bo/comptabilite',
  '/bo/reporting',
  '/bo/facturation',
  '/bo/notifications',
];

async function login(email) {
  const res = await fetch(`${API}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: email, password: PASSWORD }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) return { error: `${res.status} ${JSON.stringify(body)}` };
  if (body?.requiresOtp) return { error: 'MFA/OTP requis' };
  return { token: body?.token };
}

async function auditRole(browser, roleCode) {
  const email = `${roleCode}@asuka.test`;
  const out = {
    role: roleCode,
    email,
    login: null,
    me: null,
    menu: null,
    routes: {},
    problems: [],
    okRoutes: [],
    brokenRoutes: [],
  };

  const auth = await login(email);
  out.login = auth.error ? { ok: false, error: auth.error } : { ok: true };
  if (auth.error) {
    out.problems.push(`CONNEXION KO : ${auth.error}`);
    return out;
  }

  const meRes = await fetch(`${API}/api/v1/me`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  if (!meRes.ok) {
    out.problems.push(`GET /api/v1/me KO : ${meRes.status}`);
  } else {
    const me = await meRes.json();
    out.me = {
      status: meRes.status,
      user: me.user,
      structure: me.structure,
      operator: me.operator,
      impersonatedBy: me.impersonatedBy,
      permCount: me.permissions?.length ?? 0,
      perms: me.permissions,
    };
    out.menu = me.menu;
  }

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(
    token => window.localStorage.setItem('asuka.auth.token', token),
    auth.token
  );
  const page = await ctx.newPage();

  const consoleErrors = [];
  const apiErrors = [];
  const pageErrors = [];

  page.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (t.includes('favicon') || t.includes('Download the React DevTools')) return;
    consoleErrors.push(t.slice(0, 400));
  });
  page.on('pageerror', e => pageErrors.push(String(e?.message ?? e).slice(0, 400)));
  page.on('response', async r => {
    const u = r.url();
    if (!u.includes('/api/v1/')) return;
    if (r.status() < 400) return;
    let body = '';
    try {
      body = (await r.text()).slice(0, 300);
    } catch {
      body = '<corps illisible>';
    }
    apiErrors.push({ url: u.replace(API, ''), status: r.status(), body });
  });

  for (const route of ROUTES) {
    consoleErrors.length = 0;
    apiErrors.length = 0;
    pageErrors.length = 0;
    const res = { route, findings: [] };

    try {
      const resp = await page.goto(`${WEB}${route}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      });

      // Attendre la fin de la résolution de session (le splash « Chargement de
      // votre session… » reste affiché plusieurs secondes en dev à cause de
      // l'hydratation React + compilation à la demande de Next).
      try {
        await page
          .locator('text=Chargement de votre session')
          .waitFor({ state: 'detached', timeout: 45_000 });
      } catch {
        res.splashStuck = true;
      }
      // Laisse les requêtes de données de la page se terminer.
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(1200);

      const finalUrl = new URL(page.url()).pathname;
      res.http = resp?.status() ?? null;
      res.redirectedTo = finalUrl === route ? null : finalUrl;

      const bodyText = await page
        .locator('body')
        .innerText()
        .catch(() => '')
        .then(t => t.replace(/\s+/g, ' ').trim());

      res.textLength = bodyText.length;
      res.hasContent = bodyText.length > 150;
      res.visibleError = /une erreur est survenue|erreur survvenue|internal server error|impossible de charger|page introuvable|accès refusé|non autorisé/i.test(
        bodyText.slice(0, 3000)
      )
        ? bodyText.slice(0, 200)
        : null;
      if (res.visibleError) res.findings.push(`ERREUR AFFICHÉE: ${res.visibleError}`);
      res.emptyState = /aucun résultat|aucune donnée|rien à afficher|vide pour l'instant/i.test(
        bodyText
      );
      res.snapshot = bodyText.slice(0, 220);

    for (const a of apiErrors) {
      // 403 sur une route hors du menu du rôle = comportement attendu (RBAC).
      const expected = a.status === 403 && !out.menu?.some(m => m.route === route);
      res.findings.push(
        `${expected ? '403 attendu' : 'API'} ${a.status} ${a.url} — ${a.body}`
      );
    }
    for (const c of consoleErrors) {
      // Les « Failed to load resource » ne portent pas l'URL : on les rattache
      // au statut observé, sinon ils font doubler la ligne de chaque 403/404.
      if (/Failed to load resource/.test(c)) continue;
      res.findings.push(`CONSOLE: ${c}`);
    }
      for (const p of pageErrors) res.findings.push(`PAGEERROR: ${p}`);
      if (res.redirectedTo) {
        res.findings.push(`REDIRECTION vers ${res.redirectedTo}`);
      }
      if (res.splashStuck) res.findings.push('SPLASH bloqué (session jamais résolue)');
      if (!res.hasContent) res.findings.push(`ÉCRAN quasi vide (${res.textLength} caractères)`);
      if (res.http && res.http >= 500) res.findings.push(`HTTP ${res.http}`);
    } catch (e) {
      res.findings.push(`EXCEPTION: ${String(e?.message ?? e).slice(0, 200)}`);
    }

    out.routes[route] = res;
    if (
      res.findings.length === 0 ||
      res.findings.every(f => f.startsWith('403 attendu'))
    ) {
      if (res.hasContent && !res.redirectedTo && !res.splashStuck) out.okRoutes.push(route);
      else out.brokenRoutes.push(route);
    } else out.brokenRoutes.push(route);
  }

  await ctx.close();
  return out;
}

// Phase 4 (decisions-phase4.md DEC-P4-roles) : dg_roles/dg_structures/dg_cash/dg_groups
// supprimés (variantes de dg sans fonction propre, ADR-007) — retirés de cette liste.
const all = [
  'super_admin',
  'dg',
  'chef_agence',
  'agent_portail',
  'agent_groups',
  'caissier',
  'agent',
  'comptable',
  'recouvrement',
  'system',
];
const targets = process.argv.slice(2).length ? process.argv.slice(2) : all;

const browser = await chromium.launch();
const results = [];
for (const role of targets) {
  process.stdout.write(`\n=== agent: ${role} ===\n`);
  const r = await auditRole(browser, role);
  results.push(r);
  process.stdout.write(
    `  login=${r.login?.ok ? 'OK' : 'KO'} menu=${r.menu?.length ?? '-'} ok=${r.okRoutes.length} broken=${r.brokenRoutes.length}\n`
  );
  for (const b of r.brokenRoutes) {
    process.stdout.write(`  ✗ ${b}: ${r.routes[b].findings.join(' | ') || 'anomaly'}\n`);
  }
}
await browser.close();

mkdirSync(OUT, { recursive: true });
writeFileSync(
  `${OUT}/report-${process.env.AUDIT_ID ?? 'all'}.json`,
  JSON.stringify(results, null, 2)
);
process.stdout.write(`\nRapport écrit : ${OUT}/report-${process.env.AUDIT_ID ?? 'all'}.json\n`);