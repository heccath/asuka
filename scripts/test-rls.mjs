/**
 * test-rls.mjs — Test systématique RLS pour toutes les routes de mutation.
 * Usage: yarn workspace @repo/api exec node ../../test-rls.mjs
 * Prérequise : API running (yarn workspace @repo/api dev) + DB migrée.
 */
const API = 'http://localhost:4004';
const results = [];

async function call(method, path, body, token, label) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const txt = await res.text();
    let json; try { json = JSON.parse(txt); } catch { json = txt; }
    const ok = res.status < 400;
    results.push({ label, method, path, status: res.status, ok, error: ok ? null : (json?.message || json?.error || txt) });
    return { status: res.status, json, ok };
  } catch (err) {
    results.push({ label, method, path, status: 0, ok: false, error: err.message });
    return { status: 0, json: null, ok: false };
  }
}

async function main() {
  // Super admin plateforme
  const pf = await call('POST', '/api/v1/auth/login', { identifier: 'recit-pf@test.test', password: 'Asuka2026!Recette' }, null, 'login pf');
  const pfToken = pf.json?.token;
  if (!pfToken) { console.log('FAIL: login pf'); return; }

  // Créer tenant de test
  const code = 'T' + Date.now().toString().slice(-6);
  const created = await call('POST', '/api/v1/platform/tenants', {
    code, name: 'Test RLS', country: 'SN', currency: 'XOF',
    adminEmail: `admin-${code.toLowerCase()}@test.imf`, adminPassword: 'Test1234!',
    adminFirstName: 'Test', lastName: 'RLS'
  }, pfToken, 'create tenant');
  const tenantId = created.json?.tenant?.tenant_id;
  console.log(`Tenant ${code}: ${tenantId}`);

  // Login admin tenant
  const admin = await call('POST', '/api/v1/auth/login', { identifier: `admin-${code.toLowerCase()}@test.imf`, password: 'Test1234!' }, null, 'login admin');
  const adminToken = admin.json?.token;
  if (!adminToken) { console.log('FAIL: login admin'); return; }

  console.log('\n--- Tests RLS ---');

  // Products
  const p1 = await call('POST', '/api/v1/products', { code: 'P1', name: 'Produit 1', type: 'credit_individuel', parameters: {} }, adminToken, 'POST /products');
  const pid = p1.json?.product?.id;
  // Produit credit_groupe pour groups
  const p2 = await call('POST', '/api/v1/products', { code: 'GRP', name: 'Credit groupe', type: 'credit_groupe', parameters: {} }, adminToken, 'POST /products (credit_groupe)');
  const pgrid = p2.json?.product?.id;

  // Structures
  const s1 = await call('POST', '/api/v1/structures', { name: 'Agence 1', type: 'agence', zone: 'Dakar' }, adminToken, 'POST /structures (agence)');
  const sid = s1.json?.structure?.id;
  await call('POST', '/api/v1/structures', { name: 'PDS 1', type: 'point_de_service', zone: 'Dakar' }, adminToken, 'POST /structures (point_de_service)');

  // Users
  await call('POST', '/api/v1/portal/users', {
    email: `user1-${code.toLowerCase()}@test.imf`, password: 'Test1234!', firstName: 'User', lastName: 'One', structureId: sid, roleCodes: ['agent']
  }, adminToken, 'POST /portal/users');

  // Groups
  await call('POST', '/api/v1/groups', { name: 'Groupe Test', productId: pgrid, members: [{ clientId: 'x' }, { clientId: 'y' }, { clientId: 'z' }] }, adminToken, 'POST /groups');

  // Credits
  await call('POST', '/api/v1/credits/simulate', { productId: pid ?? '', amount: 100000, duration: 12 }, adminToken, 'POST /credits/simulate');

  // Cash
  await call('POST', '/api/v1/cash/registers', { name: 'Caisse 1', type: 'principale', structureId: sid ?? '' }, adminToken, 'POST /cash/registers');

  // Savings (withdraw — deposit via repayments)
  await call('POST', '/api/v1/savings/accounts/x/withdraw', { amount: 100 }, adminToken, 'POST /savings/accounts/:id/withdraw');

  // KYC
  await call('POST', '/api/v1/prospects', { firstName: 'Prospect', lastName: 'Test', phone: '+221770000001', zone: 'Dakar' }, adminToken, 'POST /prospects');

  // Collections
  await call('POST', '/api/v1/collections/scan', {}, adminToken, 'POST /collections/scan');

  // Repayments
  await call('POST', '/api/v1/repayments', { contractId: 'x', amount: 1000, channel: 'guichet' }, adminToken, 'POST /repayments');

  // Tontines
  await call('POST', '/api/v1/tontines', { name: 'Tontine Test', contribution: 1000 }, adminToken, 'POST /tontines');

  // Roles
  await call('POST', '/api/v1/roles', { code: 'test_role', name: 'Test Role' }, adminToken, 'POST /roles');

  // Portal
  await call('GET', '/api/v1/portal', null, adminToken, 'GET /portal');
  await call('PATCH', '/api/v1/tenant/settings', { devise: 'XOF' }, adminToken, 'PATCH /tenant/settings');
  await call('PUT', '/api/v1/tenant', { legalName: 'Test RLS SA', city: 'Dakar' }, adminToken, 'PUT /tenant');

  // Accounting
  await call('GET', '/api/v1/accounting/journal', null, adminToken, 'GET /accounting/journal');

  // Reporting
  await call('GET', '/api/v1/reporting/kpis', null, adminToken, 'GET /reporting/kpis');

  // Results
  console.log('\n=== RÉSULTATS ===');
  const passed = results.filter(r => r.ok);
  const failed = results.filter(r => !r.ok);
  console.log(`\n✅ ${passed.length} réussis:`);
  passed.forEach(r => console.log(`  ${r.method} ${r.path} → ${r.status}`));
  console.log(`\n❌ ${failed.length} échoués:`);
  failed.forEach(r => console.log(`  ${r.method} ${r.path} → ${r.status} | ${r.error?.slice(0, 120)}`));

  // Summary
  console.log(`\n=== TOTAL: ${passed.length}/${results.length} réussis ===`);

  // Cleanup
  if (tenantId) await call('DELETE', `/api/v1/platform/tenants/${tenantId}`, null, pfToken, 'cleanup');

  process.exit(failed.length > 0 ? 1 : 0);
}

main().catch(err => { console.error('FATAL:', err); process.exit(1); });
