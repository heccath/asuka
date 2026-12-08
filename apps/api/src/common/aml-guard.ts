// Gel d'avoirs (LCB-FT, phase 6) — garde-fou partagé.
//
// Avant cette phase, seul `savings/service.ts` appelait un `requireNotFrozen`
// local : un client dont `aml_status` passait à `gel` APRÈS avoir déjà un
// crédit en cours ou une caisse à encaisser pouvait continuer à être
// décaissé/remboursé/encaissé sans aucun contrôle — seules les routes KYC
// (décision, conversion) et l'épargne étaient gardées (voir
// decisions-phase1.md, decisions-phase6.md). Ce module centralise le garde-fou
// pour que credits/, cash/ et savings/ partagent la même règle plutôt que
// trois implémentations qui pourraient diverger.
import { eq } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { clients } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

/** Lève 409 si le client est sous gel LCB-FT (`clients.aml_status = 'gel'`). */
export async function requireNotFrozen(clientId: string): Promise<void> {
  const rows = await getDb()
    .select({ aml: clients.amlStatus })
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (rows[0]?.aml === 'gel') {
    throw new HttpError(
      'Les avoirs de ce client sont gelés (lutte anti-blanchiment) : opération refusée.',
      409,
      'conflict'
    );
  }
}
