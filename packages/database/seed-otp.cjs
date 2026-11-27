// Helper de recette (campagnes) — même mécanique que e2e/tests/support.ts seedOtp.
// Usage : node seed-otp.cjs <email|userId> <purpose> [code]
const { createHash } = require('node:crypto');
const { Client } = require('pg');

const [, , who, purpose, code = '000000'] = process.argv;
const hash = createHash('sha256').update(code).digest('hex');

(async () => {
  // Pas de repli codé en dur : la cible vient de DATABASE_URL (garde partagée).
  const { requireExplicitDatabase } = await import('../../scripts/assert-test-database.mjs');
  const url = requireExplicitDatabase({ url: process.env.DATABASE_URL, name: 'DATABASE_URL' });
  const c = new Client({ connectionString: url });
  await c.connect();
  const isUuid = /^[0-9a-f-]{36}$/i.test(who);
  const uid = isUuid
    ? who
    : (await c.query('SELECT id FROM users WHERE email = $1', [who])).rows[0]?.id;
  if (!uid) throw new Error(`Utilisateur introuvable : ${who}`);
  await c.query(
    `INSERT INTO otp_codes (user_id, purpose, code_hash, expires_at)
     VALUES ($1::uuid, $2, $3, now() + interval '5 minutes')`,
    [uid, purpose, hash]
  );
  console.log(`OTP ${purpose} seedé pour ${who} (${uid})`);
  await c.end();
})();
