import cors from 'cors';
import express from 'express';
import helmet from 'helmet';

import { pool } from './db/client.js';
import { getDb } from './db/context.js';
import { tenants } from './db/schema.js';
import { tenantMiddleware } from './middleware/tenant.js';
import { healthRouter } from './routes/health.js';

const app = express();
const port = Number(process.env.PORT) || 4000;

app.use(helmet());
app.use(cors());
app.use(express.json());

// Santé (hors contexte tenant)
app.use(healthRouter);

// Socle multi-tenant : transaction par requête + X-Tenant-Id (SP1-T5, ADR-003)
app.use(tenantMiddleware(pool));

// Exemple scopé RLS : renvoie le tenant courant (0 ligne si X-Tenant-Id absent).
// Les requêtes passent par getDb() → restent dans la transaction + le scopage.
app.get('/api/v1/me', async (_req, res) => {
  const db = getDb();
  const rows = await db.select().from(tenants);
  res.json({ tenants: rows });
});

app.listen(port, () => {
  console.log(`🚀 Server running on http://localhost:${port}`);
});
