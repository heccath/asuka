'use client';

import { useCallback, useEffect, useState } from 'react';

import { ApiError } from '../../lib/api';
import {
  cancelCampaignApi,
  createCampaignApi,
  deleteCampaignApi,
  fetchCampaign,
  fetchCampaigns,
  runCampaignApi,
  scheduleCampaignApi,
  updateCampaignApi,
  type ApiCampaign,
  type ApiDispatch,
  type CampaignPayload,
} from '../../lib/campaigns';
import { Badge, Button, Card, DataTable, Modal, type BadgeProps, type Column } from '../ui';

import { CampaignForm } from './CampaignForm';

const STATUS: Record<string, { label: string; tone: NonNullable<BadgeProps['tone']> }> = {
  en_preparation: { label: 'Brouillon', tone: 'neutral' },
  active: { label: 'Planifiée', tone: 'info' },
  terminee: { label: 'Terminée', tone: 'success' },
  annulee: { label: 'Annulée', tone: 'danger' },
};

const SEGMENT_LABELS: Record<string, string> = {
  clients_actifs: 'Clients actifs',
  clients_en_retard: 'Clients en retard',
  liste: 'Liste de clients',
};

const RECURRENCE_LABELS: Record<string, string> = {
  unique: 'Unique',
  quotidien: 'Quotidienne',
  hebdomadaire: 'Hebdomadaire',
  mensuel: 'Mensuelle',
};

const DISPATCH_STATUS: Record<string, { label: string; tone: NonNullable<BadgeProps['tone']> }> = {
  envoye: { label: 'Envoyé', tone: 'success' },
  echec: { label: 'Échec', tone: 'danger' },
  ignore: { label: 'Ignoré', tone: 'warning' },
};

function fmtDate(value: string | null): string {
  return value ? new Date(value).toLocaleString('fr-FR') : '—';
}

const dispatchColumns: Column<ApiDispatch>[] = [
  { key: 'createdAt', header: 'Date', render: d => fmtDate(d.createdAt) },
  { key: 'clientName', header: 'Client', render: d => d.clientName },
  { key: 'contact', header: 'Contact', render: d => d.contact ?? '—' },
  {
    key: 'status',
    header: 'Statut',
    render: d => {
      const m = DISPATCH_STATUS[d.status] ?? { label: d.status, tone: 'neutral' as const };
      return <Badge tone={m.tone}>{m.label}</Badge>;
    },
  },
  { key: 'error', header: 'Motif', render: d => d.error ?? '—' },
];

export interface CampaignsPanelProps {
  canCreate: boolean;
  canRun: boolean;
}

/** Liste des campagnes, actions de cycle de vie et suivi des envois. */
export function CampaignsPanel({ canCreate, canRun }: CampaignsPanelProps) {
  const [campaigns, setCampaigns] = useState<ApiCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<{ campaign: ApiCampaign | null } | null>(null);
  const [detail, setDetail] = useState<{ campaign: ApiCampaign; dispatches: ApiDispatch[] } | null>(
    null
  );
  const [toRun, setToRun] = useState<ApiCampaign | null>(null);

  const load = useCallback(async () => {
    try {
      setCampaigns(await fetchCampaigns());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Campagnes indisponibles.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Différé : le chargement initial ne met pas à jour l'état pendant l'effet.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function act(key: string, fn: () => Promise<unknown>, done: string): Promise<void> {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible.');
    } finally {
      setBusy(null);
    }
  }

  async function save(payload: CampaignPayload): Promise<void> {
    const editing = form?.campaign ?? null;
    if (editing) await updateCampaignApi(editing.id, payload);
    else await createCampaignApi(payload);
    setForm(null);
    setNotice(editing ? 'Campagne modifiée.' : 'Campagne créée en brouillon.');
    await load();
  }

  async function openDetail(c: ApiCampaign): Promise<void> {
    try {
      setDetail(await fetchCampaign(c.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Détail indisponible.');
    }
  }

  const columns: Column<ApiCampaign>[] = [
    { key: 'name', header: 'Campagne', render: c => <span className="font-medium">{c.name}</span> },
    {
      key: 'status',
      header: 'Statut',
      render: c => {
        const m = STATUS[c.status] ?? { label: c.status, tone: 'neutral' as const };
        return <Badge tone={m.tone}>{m.label}</Badge>;
      },
    },
    {
      key: 'audience',
      header: 'Cible',
      render: c => SEGMENT_LABELS[c.audience.segment] ?? c.audience.segment,
    },
    { key: 'channel', header: 'Canal', render: c => c.channel ?? '—' },
    {
      key: 'schedule',
      header: 'Prochain envoi',
      render: c => (
        <span>
          {fmtDate(c.nextRunAt ?? c.scheduledAt)}
          <span className="text-muted block text-xs">{RECURRENCE_LABELS[c.recurrence]}</span>
        </span>
      ),
    },
    {
      key: 'stats',
      header: 'Envois',
      render: c =>
        `${c.stats.envoye} envoyés · ${c.stats.echec} échecs · ${c.stats.ignore} ignorés`,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: c => {
        const open = c.status === 'en_preparation' || c.status === 'active';
        return (
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => void openDetail(c)}>
              Suivi
            </Button>
            {canCreate && open ? (
              <Button size="sm" variant="outline" onClick={() => setForm({ campaign: c })}>
                Modifier
              </Button>
            ) : null}
            {canCreate && c.status === 'en_preparation' ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={!c.scheduledAt}
                isLoading={busy === `sch-${c.id}`}
                onClick={() =>
                  void act(`sch-${c.id}`, () => scheduleCampaignApi(c.id), 'Campagne planifiée.')
                }
              >
                Planifier
              </Button>
            ) : null}
            {canRun && open ? (
              <Button size="sm" onClick={() => setToRun(c)}>
                Lancer maintenant
              </Button>
            ) : null}
            {canCreate && open ? (
              <Button
                size="sm"
                variant="danger-soft"
                isLoading={busy === `can-${c.id}`}
                onClick={() =>
                  void act(`can-${c.id}`, () => cancelCampaignApi(c.id), 'Campagne annulée.')
                }
              >
                Annuler
              </Button>
            ) : null}
            {canCreate && !open ? (
              <Button
                size="sm"
                variant="ghost"
                isLoading={busy === `del-${c.id}`}
                onClick={() =>
                  void act(`del-${c.id}`, () => deleteCampaignApi(c.id), 'Campagne supprimée.')
                }
              >
                Supprimer
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
        >
          {notice}
        </p>
      ) : null}
      <Card
        title="Campagnes de relance"
        subtitle="Cible, canal, modèle, planification et suivi des envois"
        actions={
          canCreate ? (
            <Button size="sm" onClick={() => setForm({ campaign: null })}>
              Nouvelle campagne
            </Button>
          ) : null
        }
      >
        <DataTable
          columns={columns}
          data={campaigns}
          rowKey={c => c.id}
          loading={loading}
          emptyMessage="Aucune campagne de relance."
        />
      </Card>

      <CampaignForm
        open={form !== null}
        campaign={form?.campaign ?? null}
        onClose={() => setForm(null)}
        onSubmit={save}
      />

      <Modal
        open={toRun !== null}
        onClose={() => setToRun(null)}
        size="sm"
        title="Lancer la campagne maintenant ?"
        description={toRun ? `« ${toRun.name} » enverra les messages immédiatement.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setToRun(null)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                const target = toRun;
                setToRun(null);
                if (target) {
                  void act(
                    `run-${target.id}`,
                    async () => {
                      const r = await runCampaignApi(target.id);
                      setNotice(
                        `Envoi terminé : ${r.envoye} envoyés, ${r.echec} échecs, ${r.ignore} ignorés.`
                      );
                    },
                    ''
                  );
                }
              }}
            >
              Lancer
            </Button>
          </>
        }
      >
        <p className="text-muted text-sm">
          Cette action ne peut pas être annulée une fois les messages partis.
        </p>
      </Modal>

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail ? `Suivi — ${detail.campaign.name}` : ''}
        footer={<Button onClick={() => setDetail(null)}>Fermer</Button>}
      >
        {detail ? (
          <DataTable
            columns={dispatchColumns}
            data={detail.dispatches}
            rowKey={d => d.id}
            emptyMessage="Aucun envoi pour le moment."
          />
        ) : null}
      </Modal>
    </div>
  );
}
