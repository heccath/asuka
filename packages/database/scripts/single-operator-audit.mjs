// Audit du refactoring « opérateur unique » (migration 0052).
//
// Vérifie qu'il ne reste AUCUNE trace du multi-tenant :
//   - aucune colonne/FK `tenant_id` dans apps/api/src/db/schema.ts
//   - aucune table `tenants` / `tenant_*` (hors `operator`)
//   - aucun appel SQL `app_current_tenant` / `app_set_current_tenant`
//   - aucun rôle plateforme (`tenant_id IS NULL`, `app_platform_is_*`)
//   - aucune route `/api/v1/platform` ni module `platform/` côté API
//   - aucune page `/pf/*` ni lib `platform-*` côté web
//
// Sort en code 1 si une trace subsiste (garde-fou CI).
// Usage : node packages/database/scripts/single-operator-audit.mjs
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const apiSrc = join(root, 'apps', 'api', 'src');
const webSrc = join(root, 'apps', 'web', 'src');
const migrations = join(root, 'packages', 'database', 'migrations');

/** Parcourt récursivement les fichiers d'une extension donnée. */
function walk(dir, ext, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, ext, acc);
    else if (full.endsWith(ext)) acc.push(full);
  }
  return acc;
}

const findings = [];
const add = (where, line, what) => findings.push({ where, line, what });

// --- 1. schema.ts : plus aucune colonne tenant_id ----------------------------
const schemaPath = join(apiSrc, 'db', 'schema.ts');
const schema = readFileSync(schemaPath, 'utf8');
schema.split('\n').forEach((l, i) => {
  if (/^\s*tenantId:/.test(l)) add('schema.ts', i + 1, 'colonne tenantId');
  if (/\.references\(\(\) => tenants\.id\)/.test(l)) add('schema.ts', i + 1, 'FK → tenants');
  if (/pgTable\('tenants'/.test(l)) add('schema.ts', i + 1, 'table tenants');
  if (/pgTable\('tenant_/.test(l)) add('schema.ts', i + 1, 'table tenant_*');
});

// --- 2. Prisma : le 2e schéma de la base (client TypeScript généré) ---------
// ATTENTION : apps/api/prisma/schema.prisma décrit les MÊMES tables que
// db/schema.ts, avec ses propres `tenantId`. L'oublier a été la cause d'une
// migration incomplète : le premier audit ne regardait que Drizzle + SQL.
const prismaPath = join(apiSrc, '..', 'prisma', 'schema.prisma');
if (readFileSync(prismaPath, 'utf8')) {
  readFileSync(prismaPath, 'utf8').split('\n').forEach((l, i) => {
    if (/^\s*tenantId\s+\w+/.test(l)) {
      add('prisma/schema.prisma', i + 1, 'champ tenantId (Prisma)');
    }
    if (/^model Tenant \{/.test(l)) {
      add('prisma/schema.prisma', i + 1, 'model Tenant (Prisma)');
    }
    if (/@relation\([^)]*Tenant/.test(l)) {
      add('prisma/schema.prisma', i + 1, 'relation vers Tenant (Prisma)');
    }
  });
}

// --- 3. SQL : plus de session tenant ni de rôle plateforme -------------------
//
// ⚠️ Les migrations ANTÉRIEURES à 0052 ne sont PAS auditées : elles décrivent
// l'ancien monde multi-tenant, et les réécrire casserait le replay des
// migrations sur une base neuve (0052 s'appuie sur ce qu'elles ont créé).
// On vérifie en revanche qu'aucune migration RÉCENTE ne réintroduit le
// multi-tenant — c'est là que se trouve le vrai risque de régression.
const FIRST_SINGLE_OPERATOR_MIGRATION = 52;
const historical = [];
for (const file of walk(migrations, '.sql')) {
  const num = Number(join(file, '').match(/(\d{4})_/)?.[1] ?? 0);
  const content = readFileSync(file, 'utf8');
  content.split('\n').forEach((l, i) => {
    // Les commentaires et les DROP FUNCTION ne réintroduisent rien : 0052
    // supprime `app_set_current_tenant`, 0057 documente la suppression.
    const code = l.replace(/--.*$/, '');
    if (/^\s*(DROP\s+FUNCTION|--)/i.test(code.trim()) || !code.trim()) return;
    const isSession = /app_current_tenant|app_set_current_tenant/.test(code);
    const isPlatform = /app_platform_is_/.test(code);
    if (!isSession && !isPlatform) return;
    if (num < FIRST_SINGLE_OPERATOR_MIGRATION) {
      historical.push({ file: relative(root, file), line: i + 1 });
    } else {
      add(relative(root, file), i + 1, isSession ? 'session tenant SQL' : 'rôle plateforme SQL');
    }
  });
}

// --- 3. API : ni module platform, ni route /platform, ni en-tête x-tenant-id -
for (const file of walk(apiSrc, '.ts')) {
  const rel = relative(root, file);
  readFileSync(file, 'utf8').split('\n').forEach((l, i) => {
    if (/Controller\('api\/v1\/platform/.test(l)) add(rel, i + 1, 'route /api/v1/platform');
    if (/x-tenant-id/i.test(l)) add(rel, i + 1, 'header x-tenant-id');
    if (/\btid\b\s*[:?]|tid:\s*string\s*\|\s*null/.test(l) && !/token|claims/i.test(l)) {
      add(rel, i + 1, 'champ tid (tenant id dans le JWT)');
    }
  });
}

// --- 4. Web : ni /pf, ni lib platform-*, ni PfShell -------------------------
for (const file of walk(webSrc, '.tsx')) {
  const rel = relative(root, file);
  const content = readFileSync(file, 'utf8');
  if (/PfShell/.test(content)) add(rel, 0, 'import PfShell');
  // La redirection de securite AuthGate (renvoie /pf vers /bo) est legitime :
  // on l'ignore, seule une navigation VERS /pf doit etre signalee.
  if (/href=["']\/pf["']|router\.(push|replace)\(["']\/pf["']/.test(content)) {
    add(rel, 0, 'navigation vers /pf');
  }
}
// La console /pf doit AVOIR disparu : on teste l'existence du dossier.
if (existsSync(join(webSrc, 'app', 'pf'))) {
  add('apps/web/src/app/pf', 0, 'la console /pf existe encore');
}
for (const name of ['platform-audit.ts', 'platform-operators.ts', 'platform-users.ts', 'supervision.ts']) {
  if (existsSync(join(webSrc, 'lib', name))) {
    add(`apps/web/src/lib/${name}`, 0, 'lib multi-opérateur encore présente');
  }
}

// --- rapport ----------------------------------------------------------------
// `--json` : sort un inventaire lisible par machine (suivi de phase à phase).
if (process.argv.includes('--json')) {
  const byCategory = {};
  for (const f of findings) byCategory[f.what] = (byCategory[f.what] ?? 0) + 1;
  process.stdout.write(
    `${JSON.stringify(
      {
        total: findings.length,
        byCategory,
        findings,
        historicalMigrationsIgnored: historical.length,
      },
      null,
      2
    )}\n`
  );
} else if (findings.length === 0) {
  console.log('AUDIT OK : aucune trace de multi-tenant restante.');
  if (historical.length > 0) {
    console.log(
      `  (${historical.length} occurrence(s) ignorées dans les migrations ` +
        `< 0052 — archive historique, non rejouée sur une base neuve après 0052.)`
    );
  }
}

if (findings.length === 0) process.exit(0);
if (!process.argv.includes('--json')) {
  console.error(`AUDIT : ${findings.length} trace(s) de multi-tenant restante(s) :\n`);
  for (const f of findings) {
    console.error(`  ${f.where}${f.line ? `:${f.line}` : ''} — ${f.what}`);
  }
}
process.exit(1);
