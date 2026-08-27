/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-orphans',
      severity: 'warn',
      from: { orphan: true, pathNot: '(\\.opencode|\\.agents|scripts)/' },
      to: {},
    },
    {
      name: 'common-no-domain-deps',
      comment: 'common/ et db/ ne dépendent d’aucun domaine métier (hors tests)',
      severity: 'warn',
      from: { path: '^apps/api/src/(common|db)/', pathNot: '\\.test\\.ts$' },
      to: { path: '^apps/api/src/(credits|cash|accounting|collections|billing|kyc|groups|savings|tontines|structures|portal|platform|repayments)' },
    },
    {
      name: 'no-direct-pool-outside-auth',
      comment: 'pool.query direct tracé (auth + health + metrics + context autorisés)',
      severity: 'info',
      from: { pathNot: '^apps/api/src/(auth/service|health|db/client|db/prisma-client|db/context|metrics|main)\\.ts' },
      to: { path: '^apps/api/src/db/client\\.ts', dependencyTypes: ['local'] },
    },
    {
      name: 'web-no-direct-fetch',
      comment: 'apps/web — fetch direct interdit, passer par lib/api.ts (info)',
      severity: 'info',
      from: { path: '^apps/web/src/' },
      to: { dependencyTypes: ['local'], path: '^apps/web/src/lib/api\\.ts' },
    },
    {
      name: 'no-console-in-api',
      comment: 'no-console hors warn/error — détecté par ESLint aussi',
      severity: 'info',
      from: { path: '^apps/api/src/' },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default'] },
    reporterOptions: { dot: { collapsePattern: 'node_modules/[^/]+' } },
  },
};
