// Contexte ambiant de la transaction HTTP (ES-PRISMA-RLS, phase 4).
//
// Extrait de db/context.ts pour que scoped-pool.ts puisse le lire sans créer
// un cycle d'import (context.ts → prisma-client.ts → scoped-pool.ts →
// context.ts). context.ts réexporte `requestContext` à l'identique : aucun
// des 36 fichiers qui l'importent via '../db/context.js' n'a besoin de
// changer.
import { AsyncLocalStorage } from 'node:async_hooks';

import type { PoolClient } from 'pg';

export const requestContext = new AsyncLocalStorage<PoolClient>();
