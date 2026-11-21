'use client';

import { useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  fetchCampaignTemplates,
  previewAudienceApi,
  type ApiAudiencePreview,
  type ApiCampaign,
  type ApiTemplate,
  type CampaignChannel,
  type CampaignPayload,
  type CampaignRecurrence,
  type CampaignSegment,
} from '../../lib/campaigns';
import { Button, Input, Modal, Select } from '../ui';

const CHANNELS: { value: CampaignChannel; label: string }[] = [
  { value: 'sms', label: 'SMS' },
  { value: 'email', label: 'E-mail' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'in_app', label: 'Notification dans l’application' },
];

const SEGMENTS: { value: CampaignSegment; label: string }[] = [
  { value: 'clients_en_retard', label: 'Clients en retard de paiement' },
  { value: 'clients_actifs', label: 'Tous les clients actifs' },
  { value: 'liste', label: 'Liste de clients (identifiants)' },
];

const RECURRENCES: { value: CampaignRecurrence; label: string }[] = [
  { value: 'unique', label: 'Envoi unique' },
  { value: 'quotidien', label: 'Chaque jour' },
  { value: 'hebdomadaire', label: 'Chaque semaine' },
  { value: 'mensuel', label: 'Chaque mois' },
];

/** ISO → valeur d'un champ datetime-local (heure locale). */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface CampaignFormProps {
  open: boolean;
  campaign: ApiCampaign | null;
  onClose: () => void;
  onSubmit: (payload: CampaignPayload) => Promise<void>;
}

/** Création / modification d'une campagne : cible, canal, modèle, planification. */
export function CampaignForm({ open, campaign, onClose, onSubmit }: CampaignFormProps) {
  // Le corps est remonté à chaque ouverture : l'état initial vient des props,
  // sans effet de remise à zéro.
  if (!open) return null;
  return (
    <CampaignFormBody
      key={campaign?.id ?? 'nouvelle'}
      campaign={campaign}
      onClose={onClose}
      onSubmit={onSubmit}
    />
  );
}

function CampaignFormBody({ campaign, onClose, onSubmit }: Omit<CampaignFormProps, 'open'>) {
  const [name, setName] = useState(campaign?.name ?? '');
  const [channel, setChannel] = useState<CampaignChannel>(campaign?.channel ?? 'sms');
  const [segment, setSegment] = useState<CampaignSegment>(
    campaign?.audience.segment ?? 'clients_en_retard'
  );
  const [minDays, setMinDays] = useState(String(campaign?.audience.minDaysOverdue ?? 1));
  const [clientIds, setClientIds] = useState((campaign?.audience.clientIds ?? []).join('\n'));
  const [templateCode, setTemplateCode] = useState(campaign?.templateCode ?? '');
  const [messageBody, setMessageBody] = useState(campaign?.messageBody ?? '');
  const [scheduledAt, setScheduledAt] = useState(toLocalInput(campaign?.scheduledAt ?? null));
  const [recurrence, setRecurrence] = useState<CampaignRecurrence>(
    campaign?.recurrence ?? 'unique'
  );
  const [templates, setTemplates] = useState<ApiTemplate[]>([]);
  const [preview, setPreview] = useState<ApiAudiencePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void fetchCampaignTemplates()
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, []);

  function audience(): CampaignPayload['audience'] {
    if (segment === 'liste') {
      return {
        segment,
        clientIds: clientIds
          .split(/[\s,;]+/)
          .map(i => i.trim())
          .filter(Boolean),
      };
    }
    if (segment === 'clients_en_retard') return { segment, minDaysOverdue: Number(minDays) || 1 };
    return { segment };
  }

  async function runPreview(): Promise<void> {
    setError(null);
    try {
      setPreview(await previewAudienceApi(audience(), channel));
    } catch (err) {
      setPreview(null);
      setError(err instanceof ApiError ? err.message : 'Aperçu impossible.');
    }
  }

  async function submit(): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        channel,
        templateCode: templateCode || null,
        messageBody: templateCode ? null : messageBody.trim() || null,
        audience: audience(),
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        recurrence,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  }

  const valid = name.trim().length > 0 && (templateCode !== '' || messageBody.trim().length > 0);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={campaign ? 'Modifier la campagne' : 'Nouvelle campagne de relance'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={!valid} isLoading={saving} onClick={() => void submit()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? (
          <p
            role="alert"
            className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
          >
            {error}
          </p>
        ) : null}
        <Input label="Nom de la campagne" value={name} onChange={e => setName(e.target.value)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Select
            label="Cible"
            value={segment}
            onChange={e => {
              setSegment(e.target.value as CampaignSegment);
              setPreview(null);
            }}
            options={SEGMENTS}
          />
          <Select
            label="Canal"
            value={channel}
            onChange={e => {
              setChannel(e.target.value as CampaignChannel);
              setPreview(null);
            }}
            options={CHANNELS}
          />
        </div>
        {segment === 'clients_en_retard' ? (
          <Input
            label="Retard minimal (jours)"
            type="number"
            min={1}
            value={minDays}
            onChange={e => setMinDays(e.target.value)}
          />
        ) : null}
        {segment === 'liste' ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="campaign-ids" className="text-ink text-sm font-medium">
              Identifiants des clients (un par ligne)
            </label>
            <textarea
              id="campaign-ids"
              rows={3}
              value={clientIds}
              onChange={e => setClientIds(e.target.value)}
              className="border-hairline bg-surface text-ink rounded-lg border p-2 font-mono text-xs"
            />
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="outline" onClick={() => void runPreview()}>
            Aperçu de la cible
          </Button>
          {preview ? (
            <p role="status" className="text-sm">
              {preview.total} clients ciblés, {preview.reachable} joignables
              {preview.unreachable > 0 ? `, ${preview.unreachable} sans contact` : ''}
              {preview.frozen > 0 ? `, ${preview.frozen} gelés (exclus)` : ''}.
            </p>
          ) : null}
        </div>
        <Select
          label="Modèle de message"
          value={templateCode}
          onChange={e => setTemplateCode(e.target.value)}
          placeholder="Message libre"
          options={templates.map(t => ({ value: t.code, label: `${t.code} (${t.channel})` }))}
        />
        {templateCode === '' ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="campaign-body" className="text-ink text-sm font-medium">
              Message
            </label>
            <textarea
              id="campaign-body"
              rows={3}
              value={messageBody}
              onChange={e => setMessageBody(e.target.value)}
              className="border-hairline bg-surface text-ink rounded-lg border p-2 text-sm"
            />
            <p className="text-muted text-xs">
              Variables disponibles : {'{nom}'}, {'{prenom}'}, {'{montant}'}, {'{date}'}.
            </p>
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Date et heure d’envoi"
            type="datetime-local"
            value={scheduledAt}
            onChange={e => setScheduledAt(e.target.value)}
          />
          <Select
            label="Récurrence"
            value={recurrence}
            onChange={e => setRecurrence(e.target.value as CampaignRecurrence)}
            options={RECURRENCES}
          />
        </div>
      </div>
    </Modal>
  );
}
