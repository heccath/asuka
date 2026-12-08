// Invariants minimaux d'une base d'IMF correctement migrée et seedée
// (PLAN-P2-create, réutilisé par .github/workflows/ci.yml et
// create-establishment.mjs). Ne remplace pas single-operator-audit.mjs
// (statique, sur le code) : ceci vérifie une base VIVANTE.
import pg from 'pg';

/**
 * @returns {Promise<{ ok: boolean, details: Record<string, number> }>}
 */
export async function checkOperatorInvariants(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const r = await client.query(`
      SELECT
        (SELECT count(*)::int FROM operator) AS operators,
        (SELECT count(*)::int FROM role_permissions rp JOIN roles r ON r.id = rp.role_id
          WHERE r.code = 'super_admin') AS super_admin_perms,
        (SELECT count(*)::int FROM roles WHERE code IN
          ('agent','caissier','chef_agence','dg','comptable','recouvrement')) AS roles_metier
    `);
    const details = r.rows[0];
    const ok = details.operators === 1 && details.super_admin_perms >= 70 && details.roles_metier >= 6;
    return { ok, details };
  } finally {
    await client.end();
  }
}
