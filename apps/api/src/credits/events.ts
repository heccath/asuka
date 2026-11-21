// Historique daté des étapes d'une demande de crédit (D1, migration 0075) et
// règles transverses du circuit : crédit de groupe, délégations par montant.
import { sql } from 'drizzle-orm';

import { getDb } from '../db/context.js';
import { loanApplicationEvents } from '../db/schema.js';
import { HttpError } from '../http-errors.js';

type ApplicationStatus = (typeof loanApplicationEvents.fromStatus.enumValues)[number];

export interface ApplicationEventInput {
  applicationId: string;
  kind: string;
  fromStatus?: ApplicationStatus | null;
  toStatus?: ApplicationStatus | null;
  comment?: string | null;
  payload?: Record<string, unknown>;
}

/** Ajoute une ligne à la frise de la demande. L'acteur est l'utilisateur de la requête. */
export async function recordApplicationEvent(input: ApplicationEventInput): Promise<void> {
  await getDb()
    .insert(loanApplicationEvents)
    .values({
      applicationId: input.applicationId,
      kind: input.kind,
      fromStatus: input.fromStatus ?? null,
      toStatus: input.toStatus ?? null,
      actorId: sql`app_current_user()`,
      comment: input.comment ?? null,
      payload: input.payload ?? {},
    });
}

/**
 * Crédit de groupe : un produit `credit_groupe` exige un groupe actif dont le
 * client demandeur est membre ; tout autre produit refuse un groupe.
 * Renvoie le type du produit.
 */
export async function assertGroupForApplication(input: {
  productId: string;
  clientId: string;
  groupId?: string | null;
}): Promise<{ productType: string; productStatus: string }> {
  const db = getDb();
  const prod = await db.execute<{ type: string; status: string }>(
    sql`SELECT type::text AS type, status::text AS status FROM products WHERE id = ${input.productId}::uuid`
  );
  const product = prod.rows[0];
  if (!product) throw new HttpError('Produit inconnu.', 404, 'not_found');

  if (product.type === 'credit_groupe') {
    if (!input.groupId) {
      throw new HttpError(
        'Un produit de crédit de groupe exige le groupe emprunteur (groupId).',
        422,
        'group_required'
      );
    }
    const grp = await db.execute<{ status: string }>(
      sql`SELECT status FROM solidary_groups WHERE id = ${input.groupId}::uuid`
    );
    if (!grp.rows[0]) throw new HttpError('Groupe inconnu.', 404, 'not_found');
    if (grp.rows[0].status !== 'actif') {
      throw new HttpError(
        `Le groupe n'est pas actif (statut « ${grp.rows[0].status} »).`,
        422,
        'group_inactive'
      );
    }
    const member = await db.execute(sql`
      SELECT 1 FROM group_members
      WHERE group_id = ${input.groupId}::uuid AND client_id = ${input.clientId}::uuid
        AND status = 'actif' AND left_at IS NULL
    `);
    if (member.rows.length === 0) {
      throw new HttpError(
        "Le client demandeur n'est pas membre actif de ce groupe.",
        422,
        'not_group_member'
      );
    }
  } else if (input.groupId) {
    throw new HttpError(
      "Un groupe n'est accepté que pour un produit de crédit de groupe.",
      422,
      'group_not_allowed'
    );
  }
  return { productType: product.type, productStatus: product.status };
}

/**
 * Délégation par montant (P5, role_delegations) : plafond de validation d'un
 * utilisateur pour une action (`credits.decider`, `credits.approuver`).
 * Plafond = le plus haut des plafonds de ses rôles ; aucune délégation
 * configurée sur ses rôles = pas de plafond (comportement historique).
 */
export async function assertWithinDelegation(
  userId: string,
  action: 'credits.decider' | 'credits.approuver',
  amount: number
): Promise<void> {
  const rows = await getDb().execute<{ max: string | null; n: number }>(sql`
    SELECT MAX(d.max_amount)::text AS max, COUNT(*)::int AS n
    FROM role_delegations d
    JOIN user_roles ur ON ur.role_id = d.role_id
    WHERE ur.user_id = ${userId}::uuid AND d.action = ${action}
  `);
  const r = rows.rows[0];
  if (!r || r.n === 0 || r.max == null) return;
  const ceiling = Number(r.max);
  if (amount > ceiling) {
    throw new HttpError(
      `Montant ${amount.toLocaleString('fr-FR')} XOF supérieur à votre délégation (${ceiling.toLocaleString('fr-FR')} XOF) : escaladez la décision.`,
      403,
      'delegation_exceeded'
    );
  }
}
