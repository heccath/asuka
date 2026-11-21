// Campagnes de relance programmées (plan de finalisation D10a).
//
// Une campagne de relance = une cible (segment de clients), un canal, un modèle
// de notification (ou un message libre) et une planification (date + récurrence).
// L'envoi passe par le moteur de notifications existant (`sendNotification`) ;
// chaque destinataire laisse une ligne dans `campaign_dispatches` (envoyé, en
// échec ou ignoré) : c'est le suivi affiché à l'écran.
//
// Cohabite avec les campagnes TERRAIN (`kind = 'terrain'`, migration 0001) sans
// y toucher. Ne touche PAS à la logique de relance du recouvrement (collections).
//
// SQL brut via getDb() : la requête HTTP (ou le planificateur) a déjà posé le
// contexte transactionnel RLS (voir `runDueCampaigns` pour l'appel planifié).
import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';

import { auditWrite } from '../db/audit.js';
import { getDb } from '../db/context.js';
import { HttpError } from '../http-errors.js';
import {
  renderTemplate,
  sendNotification,
  type NotificationChannel,
} from '../notifications/service.js';

export const CAMPAIGN_CHANNELS = ['sms', 'email', 'in_app', 'whatsapp'] as const;
export const CAMPAIGN_RECURRENCES = ['unique', 'quotidien', 'hebdomadaire', 'mensuel'] as const;
export const AUDIENCE_SEGMENTS = ['clients_actifs', 'clients_en_retard', 'liste'] as const;

export type CampaignRecurrence = (typeof CAMPAIGN_RECURRENCES)[number];
export type AudienceSegment = (typeof AUDIENCE_SEGMENTS)[number];

/** Plafond de destinataires par exécution (garde-fou coût SMS). */
export const MAX_AUDIENCE = 5000;

export interface Audience {
  segment: AudienceSegment;
  /** Segment `clients_en_retard` : retard minimal en jours (défaut 1). */
  minDaysOverdue?: number;
  /** Segment `liste` : identifiants de clients. */
  clientIds?: string[];
}

export interface CampaignInput {
  name: string;
  channel: NotificationChannel;
  templateCode?: string | null;
  messageBody?: string | null;
  audience: Audience;
  scheduledAt?: Date | null;
  recurrence?: CampaignRecurrence;
  endsAt?: string | null;
}

export interface CampaignView {
  id: string;
  name: string;
  status: string;
  channel: string | null;
  templateCode: string | null;
  messageBody: string | null;
  audience: Audience;
  scheduledAt: Date | null;
  recurrence: string;
  nextRunAt: Date | null;
  lastRunAt: Date | null;
  endsAt: string | null;
  createdAt: Date;
  stats: { envoye: number; echec: number; ignore: number };
}

export interface DispatchView {
  id: string;
  runId: string;
  clientId: string;
  clientName: string;
  channel: string;
  contact: string | null;
  status: string;
  error: string | null;
  createdAt: Date;
}

export interface RunResult {
  runId: string;
  total: number;
  envoye: number;
  echec: number;
  ignore: number;
  status: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------
export function parseAudience(raw: unknown): Audience {
  if (!raw || typeof raw !== 'object') {
    throw new HttpError('audience (cible) est requise.', 400, 'bad_request');
  }
  const a = raw as Record<string, unknown>;
  if (!(AUDIENCE_SEGMENTS as readonly string[]).includes(a.segment as string)) {
    throw new HttpError(
      `audience.segment invalide (${AUDIENCE_SEGMENTS.join('|')}).`,
      400,
      'bad_request'
    );
  }
  const segment = a.segment as AudienceSegment;
  if (segment === 'liste') {
    const ids = Array.isArray(a.clientIds) ? a.clientIds : [];
    if (ids.length === 0 || !ids.every(i => typeof i === 'string' && UUID_RE.test(i))) {
      throw new HttpError(
        'audience.clientIds : au moins un identifiant de client (UUID) est requis.',
        400,
        'bad_request'
      );
    }
    return { segment, clientIds: [...new Set(ids as string[])] };
  }
  if (segment === 'clients_en_retard') {
    const days = a.minDaysOverdue === undefined ? 1 : Number(a.minDaysOverdue);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      throw new HttpError(
        'audience.minDaysOverdue doit être un entier entre 1 et 3650.',
        400,
        'bad_request'
      );
    }
    return { segment, minDaysOverdue: days };
  }
  return { segment };
}

export function validateCampaignInput(body: Record<string, unknown>): CampaignInput {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 120) {
    throw new HttpError('name est requis (120 caractères max).', 400, 'bad_request');
  }
  if (!(CAMPAIGN_CHANNELS as readonly string[]).includes(body.channel as string)) {
    throw new HttpError(`channel invalide (${CAMPAIGN_CHANNELS.join('|')}).`, 400, 'bad_request');
  }
  const templateCode =
    typeof body.templateCode === 'string' && body.templateCode.trim()
      ? body.templateCode.trim()
      : null;
  const messageBody =
    typeof body.messageBody === 'string' && body.messageBody.trim()
      ? body.messageBody.trim()
      : null;
  if (!templateCode && !messageBody) {
    throw new HttpError('templateCode ou messageBody est requis.', 400, 'bad_request');
  }
  const recurrence = (body.recurrence ?? 'unique') as string;
  if (!(CAMPAIGN_RECURRENCES as readonly string[]).includes(recurrence)) {
    throw new HttpError(
      `recurrence invalide (${CAMPAIGN_RECURRENCES.join('|')}).`,
      400,
      'bad_request'
    );
  }
  let scheduledAt: Date | null = null;
  if (body.scheduledAt !== undefined && body.scheduledAt !== null && body.scheduledAt !== '') {
    scheduledAt = new Date(String(body.scheduledAt));
    if (Number.isNaN(scheduledAt.getTime())) {
      throw new HttpError('scheduledAt doit être une date ISO valide.', 400, 'bad_request');
    }
  }
  let endsAt: string | null = null;
  if (typeof body.endsAt === 'string' && body.endsAt) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(body.endsAt)) {
      throw new HttpError('endsAt doit être au format AAAA-MM-JJ.', 400, 'bad_request');
    }
    endsAt = body.endsAt;
  }
  return {
    name,
    channel: body.channel as NotificationChannel,
    templateCode,
    messageBody,
    audience: parseAudience(body.audience),
    scheduledAt,
    recurrence: recurrence as CampaignRecurrence,
    endsAt,
  };
}

/** Prochaine échéance strictement après `now`, par pas de la récurrence. */
export function nextRunAfter(base: Date, recurrence: CampaignRecurrence, now: Date): Date | null {
  if (recurrence === 'unique') return null;
  const next = new Date(base.getTime());
  let guard = 0;
  while (next.getTime() <= now.getTime() && guard++ < 5000) {
    if (recurrence === 'quotidien') next.setUTCDate(next.getUTCDate() + 1);
    else if (recurrence === 'hebdomadaire') next.setUTCDate(next.getUTCDate() + 7);
    else next.setUTCMonth(next.getUTCMonth() + 1);
  }
  return next;
}

// ---------------------------------------------------------------------------
// Cible
// ---------------------------------------------------------------------------
interface Recipient {
  id: string;
  firstName: string | null;
  lastName: string | null;
  legalName: string | null;
  phone: string | null;
  email: string | null;
  frozen: boolean;
  amountDue: number;
}

function displayName(r: {
  firstName: string | null;
  lastName: string | null;
  legalName: string | null;
}): string {
  return (
    [r.firstName, r.lastName].filter(Boolean).join(' ') ||
    r.legalName ||
    'Client sans nom'
  ).trim();
}

export async function resolveAudience(audience: Audience): Promise<Recipient[]> {
  const db = getDb();
  type Row = {
    id: string;
    first_name: string | null;
    last_name: string | null;
    legal_name: string | null;
    phone: string | null;
    email: string | null;
    aml_status: string;
    amount_due: string | null;
  };
  let rows: Row[];
  if (audience.segment === 'clients_en_retard') {
    const res = await db.execute<Row>(sql`
      SELECT c.id, c.first_name, c.last_name, c.legal_name, c.phone, c.email, c.aml_status::text AS aml_status,
             COALESCE(SUM(GREATEST(i.total - i.paid_amount, 0)), 0)::text AS amount_due
        FROM clients c
        JOIN contracts ct ON ct.client_id = c.id AND ct.deleted_at IS NULL
        JOIN arrears a ON a.contract_id = ct.id
        JOIN installments i ON i.id = a.installment_id
       WHERE c.deleted_at IS NULL
         AND a.status <> 'regularise'
         AND a.days_overdue >= ${audience.minDaysOverdue ?? 1}
       GROUP BY c.id
       ORDER BY c.id
       LIMIT ${MAX_AUDIENCE}`);
    rows = res.rows;
  } else if (audience.segment === 'liste') {
    const ids = (audience.clientIds ?? []).filter(i => UUID_RE.test(i));
    const res = await db.execute<Row>(sql`
      SELECT c.id, c.first_name, c.last_name, c.legal_name, c.phone, c.email, c.aml_status::text AS aml_status,
             NULL::text AS amount_due
        FROM clients c
       WHERE c.deleted_at IS NULL
         AND c.id IN (${sql.join(
           ids.length > 0 ? ids.map(i => sql`${i}::uuid`) : [sql`NULL::uuid`],
           sql`, `
         )})
       ORDER BY c.id
       LIMIT ${MAX_AUDIENCE}`);
    rows = res.rows;
  } else {
    const res = await db.execute<Row>(sql`
      SELECT c.id, c.first_name, c.last_name, c.legal_name, c.phone, c.email, c.aml_status::text AS aml_status,
             NULL::text AS amount_due
        FROM clients c
       WHERE c.deleted_at IS NULL AND c.status = 'client'
       ORDER BY c.id
       LIMIT ${MAX_AUDIENCE}`);
    rows = res.rows;
  }
  return rows.map(r => ({
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    legalName: r.legal_name,
    phone: r.phone,
    email: r.email,
    frozen: r.aml_status === 'gel',
    amountDue: Number(r.amount_due ?? 0),
  }));
}

function contactFor(channel: NotificationChannel, r: Recipient): string | null {
  if (channel === 'sms' || channel === 'whatsapp') return r.phone?.trim() || null;
  if (channel === 'email') return r.email?.trim() || null;
  return r.id; // in_app : adressé au client
}

/** Taille de la cible et échantillon — alimente l'aperçu de l'assistant. */
export async function previewAudience(
  audience: Audience,
  channel: NotificationChannel
): Promise<{
  total: number;
  reachable: number;
  unreachable: number;
  frozen: number;
  sample: { id: string; name: string; contact: string | null }[];
}> {
  const recipients = await resolveAudience(audience);
  const reachable = recipients.filter(r => !r.frozen && contactFor(channel, r));
  return {
    total: recipients.length,
    reachable: reachable.length,
    unreachable: recipients.filter(r => !r.frozen && !contactFor(channel, r)).length,
    frozen: recipients.filter(r => r.frozen).length,
    sample: recipients.slice(0, 5).map(r => ({
      id: r.id,
      name: displayName(r),
      contact: contactFor(channel, r),
    })),
  };
}

// ---------------------------------------------------------------------------
// CRUD
// ---------------------------------------------------------------------------
type CampaignRow = {
  id: string;
  name: string;
  status: string;
  channel: string | null;
  template_code: string | null;
  message_body: string | null;
  audience: Audience;
  scheduled_at: Date | string | null;
  recurrence: string;
  next_run_at: Date | string | null;
  last_run_at: Date | string | null;
  ends_at: string | null;
  created_at: Date | string;
  envoye?: string;
  echec?: string;
  ignore?: string;
};

/** Le pilote renvoie les timestamptz du SQL brut en chaînes : on normalise en Date. */
function toDate(v: Date | string | null): Date | null {
  return v === null ? null : new Date(v);
}

function toView(r: CampaignRow): CampaignView {
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    channel: r.channel,
    templateCode: r.template_code,
    messageBody: r.message_body,
    audience: r.audience,
    scheduledAt: toDate(r.scheduled_at),
    recurrence: r.recurrence,
    nextRunAt: toDate(r.next_run_at),
    lastRunAt: toDate(r.last_run_at),
    endsAt: r.ends_at,
    createdAt: new Date(r.created_at),
    stats: {
      envoye: Number(r.envoye ?? 0),
      echec: Number(r.echec ?? 0),
      ignore: Number(r.ignore ?? 0),
    },
  };
}

const SELECT_VIEW = sql`
  SELECT c.id, c.name, c.status, c.channel, c.template_code, c.message_body, c.audience,
         c.scheduled_at, c.recurrence, c.next_run_at, c.last_run_at, c.ends_at::text AS ends_at, c.created_at,
         (SELECT COUNT(*) FROM campaign_dispatches d WHERE d.campaign_id = c.id AND d.status = 'envoye')::text AS envoye,
         (SELECT COUNT(*) FROM campaign_dispatches d WHERE d.campaign_id = c.id AND d.status = 'echec')::text AS echec,
         (SELECT COUNT(*) FROM campaign_dispatches d WHERE d.campaign_id = c.id AND d.status = 'ignore')::text AS ignore
    FROM campaigns c`;

export async function listCampaigns(): Promise<CampaignView[]> {
  const res = await getDb().execute<CampaignRow>(
    sql`${SELECT_VIEW} WHERE c.kind = 'relance' AND c.deleted_at IS NULL ORDER BY c.created_at DESC LIMIT 200`
  );
  return res.rows.map(toView);
}

async function loadCampaign(id: string): Promise<CampaignView> {
  if (!UUID_RE.test(id)) throw new HttpError('Campagne introuvable.', 404, 'not_found');
  const res = await getDb().execute<CampaignRow>(
    sql`${SELECT_VIEW} WHERE c.id = ${id}::uuid AND c.kind = 'relance' AND c.deleted_at IS NULL`
  );
  if (res.rows.length === 0) throw new HttpError('Campagne introuvable.', 404, 'not_found');
  return toView(res.rows[0]);
}

export async function getCampaign(
  id: string
): Promise<{ campaign: CampaignView; dispatches: DispatchView[] }> {
  const campaign = await loadCampaign(id);
  const res = await getDb().execute<{
    id: string;
    run_id: string;
    client_id: string;
    first_name: string | null;
    last_name: string | null;
    legal_name: string | null;
    channel: string;
    contact: string | null;
    status: string;
    error: string | null;
    created_at: Date | string;
  }>(sql`
    SELECT d.id, d.run_id, d.client_id, cl.first_name, cl.last_name, cl.legal_name,
           d.channel, d.contact, d.status, d.error, d.created_at
      FROM campaign_dispatches d
      JOIN clients cl ON cl.id = d.client_id
     WHERE d.campaign_id = ${id}::uuid
     ORDER BY d.created_at DESC, d.id
     LIMIT 300`);
  return {
    campaign,
    dispatches: res.rows.map(r => ({
      id: r.id,
      runId: r.run_id,
      clientId: r.client_id,
      clientName: displayName({
        firstName: r.first_name,
        lastName: r.last_name,
        legalName: r.legal_name,
      }),
      channel: r.channel,
      contact: r.contact,
      status: r.status,
      error: r.error,
      createdAt: new Date(r.created_at),
    })),
  };
}

async function assertTemplate(input: CampaignInput): Promise<void> {
  if (!input.templateCode) return;
  const res = await getDb().execute<{ channel: string }>(
    sql`SELECT channel FROM notification_templates WHERE code = ${input.templateCode}`
  );
  if (res.rows.length === 0) {
    throw new HttpError(`Modèle « ${input.templateCode} » introuvable.`, 400, 'bad_request');
  }
}

export async function listTemplates(): Promise<
  { code: string; channel: string; subject: string | null; body: string }[]
> {
  const res = await getDb().execute<{
    code: string;
    channel: string;
    subject: string | null;
    body: string;
  }>(sql`SELECT code, channel, subject, body FROM notification_templates ORDER BY code`);
  return res.rows;
}

export async function createCampaign(actor: string, input: CampaignInput): Promise<CampaignView> {
  await assertTemplate(input);
  const res = await getDb().execute<{ id: string }>(sql`
    INSERT INTO campaigns (name, kind, status, channel, template_code, message_body, audience,
                           scheduled_at, recurrence, ends_at, created_by)
    VALUES (${input.name}, 'relance', 'en_preparation', ${input.channel}, ${input.templateCode ?? null},
            ${input.messageBody ?? null}, ${JSON.stringify(input.audience)}::jsonb,
            ${input.scheduledAt ? input.scheduledAt.toISOString() : null}::timestamptz,
            ${input.recurrence ?? 'unique'}, ${input.endsAt ?? null}::date, ${actor}::uuid)
    RETURNING id`);
  const id = res.rows[0].id;
  await auditWrite({
    action: 'campaigns.create',
    entityType: 'campaigns',
    entityId: id,
    after: { name: input.name, channel: input.channel, audience: input.audience },
  });
  return loadCampaign(id);
}

export async function updateCampaign(id: string, input: CampaignInput): Promise<CampaignView> {
  const current = await loadCampaign(id);
  if (current.status === 'terminee' || current.status === 'annulee') {
    throw new HttpError(
      `Une campagne ${current.status === 'terminee' ? 'terminée' : 'annulée'} ne peut plus être modifiée.`,
      409,
      'conflict'
    );
  }
  await assertTemplate(input);
  await getDb().execute(sql`
    UPDATE campaigns
       SET name = ${input.name}, channel = ${input.channel}, template_code = ${input.templateCode ?? null},
           message_body = ${input.messageBody ?? null}, audience = ${JSON.stringify(input.audience)}::jsonb,
           scheduled_at = ${input.scheduledAt ? input.scheduledAt.toISOString() : null}::timestamptz,
           next_run_at = CASE WHEN status = 'active'
                              THEN ${input.scheduledAt ? input.scheduledAt.toISOString() : null}::timestamptz
                              ELSE next_run_at END,
           recurrence = ${input.recurrence ?? 'unique'}, ends_at = ${input.endsAt ?? null}::date,
           updated_at = now()
     WHERE id = ${id}::uuid`);
  await auditWrite({
    action: 'campaigns.update',
    entityType: 'campaigns',
    entityId: id,
    before: { name: current.name, audience: current.audience },
    after: { name: input.name, audience: input.audience },
  });
  return loadCampaign(id);
}

/** Planifie la campagne : brouillon → active, avec une échéance future. */
export async function scheduleCampaign(id: string, now = new Date()): Promise<CampaignView> {
  const current = await loadCampaign(id);
  if (current.status !== 'en_preparation' && current.status !== 'active') {
    throw new HttpError('Seul un brouillon peut être planifié.', 409, 'conflict');
  }
  if (!current.scheduledAt) {
    throw new HttpError(
      'Une date de planification est requise avant de planifier.',
      400,
      'bad_request'
    );
  }
  if (current.scheduledAt.getTime() <= now.getTime() && current.recurrence === 'unique') {
    throw new HttpError('La date de planification doit être dans le futur.', 400, 'bad_request');
  }
  const next =
    current.scheduledAt.getTime() > now.getTime()
      ? current.scheduledAt
      : nextRunAfter(current.scheduledAt, current.recurrence as CampaignRecurrence, now);
  await getDb().execute(sql`
    UPDATE campaigns SET status = 'active', next_run_at = ${next ? next.toISOString() : null}::timestamptz,
           updated_at = now()
     WHERE id = ${id}::uuid`);
  await auditWrite({
    action: 'campaigns.schedule',
    entityType: 'campaigns',
    entityId: id,
    after: { nextRunAt: next },
  });
  return loadCampaign(id);
}

export async function cancelCampaign(id: string): Promise<CampaignView> {
  const current = await loadCampaign(id);
  if (current.status === 'terminee' || current.status === 'annulee') {
    throw new HttpError('Cette campagne est déjà close.', 409, 'conflict');
  }
  await getDb().execute(
    sql`UPDATE campaigns SET status = 'annulee', next_run_at = NULL, updated_at = now() WHERE id = ${id}::uuid`
  );
  await auditWrite({ action: 'campaigns.cancel', entityType: 'campaigns', entityId: id });
  return loadCampaign(id);
}

/** Suppression logique (jamais de DELETE physique). */
export async function deleteCampaign(id: string): Promise<{ status: string }> {
  const current = await loadCampaign(id);
  if (current.status === 'active') {
    throw new HttpError('Annulez la campagne planifiée avant de la supprimer.', 409, 'conflict');
  }
  await getDb().execute(
    sql`UPDATE campaigns SET deleted_at = now(), updated_at = now() WHERE id = ${id}::uuid`
  );
  await auditWrite({ action: 'campaigns.delete', entityType: 'campaigns', entityId: id });
  return { status: 'deleted' };
}

// ---------------------------------------------------------------------------
// Exécution
// ---------------------------------------------------------------------------

/**
 * Exécute une campagne maintenant : résout la cible, envoie via le moteur de
 * notifications, journalise chaque destinataire. Un échec d'envoi n'interrompt
 * pas la campagne (statut `echec` sur la ligne). Un client gelé LCB-FT ou sans
 * contact pour le canal est `ignore`.
 */
export async function runCampaign(id: string, now = new Date()): Promise<RunResult> {
  const db = getDb();
  const locked = await db.execute<{ id: string }>(
    sql`SELECT id FROM campaigns WHERE id = ${id}::uuid AND kind = 'relance' AND deleted_at IS NULL FOR UPDATE`
  );
  if (locked.rows.length === 0) throw new HttpError('Campagne introuvable.', 404, 'not_found');
  const campaign = await loadCampaign(id);
  if (campaign.status === 'terminee' || campaign.status === 'annulee') {
    throw new HttpError('Une campagne close ne peut plus être exécutée.', 409, 'conflict');
  }
  const channel = campaign.channel as NotificationChannel;
  const recipients = await resolveAudience(campaign.audience);
  const runId = randomUUID();
  const today = now.toLocaleDateString('fr-FR');
  const result: RunResult = {
    runId,
    total: recipients.length,
    envoye: 0,
    echec: 0,
    ignore: 0,
    status: campaign.status,
  };

  for (const r of recipients) {
    const contact = contactFor(channel, r);
    let status: 'envoye' | 'echec' | 'ignore' = 'envoye';
    let error: string | null = null;
    let notificationId: string | null = null;
    if (r.frozen) {
      status = 'ignore';
      error = 'Client gelé (LCB-FT) : aucun envoi.';
    } else if (!contact) {
      status = 'ignore';
      error = `Aucun contact pour le canal « ${channel} ».`;
    } else {
      const context: Record<string, unknown> = {
        nom: displayName(r),
        prenom: r.firstName ?? '',
        montant: r.amountDue > 0 ? `${r.amountDue.toLocaleString('fr-FR')} FCFA` : '',
        date: today,
      };
      if (!campaign.templateCode) {
        context.message = renderTemplate(campaign.messageBody ?? '', [], context);
      }
      try {
        const sent = await sendNotification({
          templateCode: campaign.templateCode ?? undefined,
          recipientType: 'client',
          recipientId: r.id,
          contact,
          context,
          channel,
        });
        notificationId = sent.notificationId;
      } catch (err) {
        status = 'echec';
        error = (err as Error).message.slice(0, 500);
      }
    }
    await db.execute(sql`
      INSERT INTO campaign_dispatches (campaign_id, run_id, client_id, channel, contact, status, notification_id, error)
      VALUES (${id}::uuid, ${runId}::uuid, ${r.id}::uuid, ${channel}, ${contact}, ${status},
              ${notificationId}::uuid, ${error})`);
    result[status] += 1;
  }

  // Prochaine échéance : unique → terminée ; récurrente → pas suivant (ou
  // terminée si la date de fin est dépassée).
  const base = campaign.nextRunAt ?? campaign.scheduledAt ?? now;
  const next = nextRunAfter(base, campaign.recurrence as CampaignRecurrence, now);
  const ended =
    campaign.recurrence === 'unique' ||
    (next !== null &&
      campaign.endsAt !== null &&
      next.toISOString().slice(0, 10) > campaign.endsAt);
  const manualOnDraft = campaign.status === 'en_preparation';
  const newStatus = ended ? 'terminee' : manualOnDraft ? 'en_preparation' : 'active';
  await db.execute(sql`
    UPDATE campaigns
       SET last_run_at = ${now.toISOString()}::timestamptz,
           status = ${newStatus},
           next_run_at = ${ended || manualOnDraft ? null : next ? next.toISOString() : null}::timestamptz,
           updated_at = now()
     WHERE id = ${id}::uuid`);
  result.status = newStatus;
  await auditWrite({
    action: 'campaigns.run',
    entityType: 'campaigns',
    entityId: id,
    after: { runId, total: result.total, envoye: result.envoye, echec: result.echec },
  });
  return result;
}

/**
 * POINT D'ENTRÉE DU PLANIFICATEUR : exécute toutes les campagnes de relance
 * planifiées dont l'échéance est atteinte. À appeler dans un contexte de requête
 * (transaction + `app_set_current_user`) ; renvoie un résumé par campagne.
 * Une campagne qui échoue n'empêche pas les suivantes.
 */
export async function runDueCampaigns(
  now = new Date()
): Promise<{ campaignId: string; result?: RunResult; error?: string }[]> {
  const due = await getDb().execute<{ id: string }>(sql`
    SELECT id FROM campaigns
     WHERE kind = 'relance' AND status = 'active' AND deleted_at IS NULL
       AND next_run_at IS NOT NULL AND next_run_at <= ${now.toISOString()}::timestamptz
     ORDER BY next_run_at`);
  const out: { campaignId: string; result?: RunResult; error?: string }[] = [];
  for (const row of due.rows) {
    try {
      out.push({ campaignId: row.id, result: await runCampaign(row.id, now) });
    } catch (err) {
      out.push({ campaignId: row.id, error: (err as Error).message });
    }
  }
  return out;
}
