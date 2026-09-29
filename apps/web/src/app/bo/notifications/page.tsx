// Notifications (SC-BO-47) : envois multi-canaux (SMS, email, in-app, WhatsApp)
// branchés sur /api/v1/notifications (notifications.lire + notifications.envoyer).
// Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  fetchNotifications,
  sendNotificationApi,
  type ApiNotification,
} from '../../../lib/notifications';

interface NotificationRow {
  id: string;
  templateId: string | null;
  recipientType: string;
  recipientId: string;
  recipient: string;
  status: string;
  sentAt: string;
}

const DEMO_NOTIFICATIONS: NotificationRow[] = [
  {
    id: 'N-1042',
    templateId: 'tpl-relance-3j',
    recipientType: 'client',
    recipientId: 'CL-101',
    recipient: 'Awa Diop · +221 77 123 45 67',
    status: 'envoyee',
    sentAt: '12/08/2026 08:30',
  },
  {
    id: 'N-1041',
    templateId: 'tpl-bienvenue',
    recipientType: 'client',
    recipientId: 'CL-102',
    recipient: 'Oumar Sarr · in_app',
    status: 'envoyee',
    sentAt: '12/08/2026 08:12',
  },
  {
    id: 'N-1038',
    templateId: null,
    recipientType: 'agent',
    recipientId: 'US-504',
    recipient: 'Fatou Ba · +221 76 555 12 34',
    status: 'echouee',
    sentAt: '11/08/2026 17:45',
  },
];

const statusTone: Record<string, 'success' | 'danger' | 'warning' | 'neutral'> = {
  envoyee: 'success',
  echouee: 'danger',
  planifiee: 'warning',
  annulee: 'neutral',
};

const statusLabel: Record<string, string> = {
  envoyee: 'Envoyée',
  echouee: 'Échouée',
  planifiee: 'Planifiée',
  annulee: 'Annulée',
};

export default function NotificationsPage() {
  const { isDemo, permissions } = useSession();
  const canSend = permissions.some(p => p.module === 'notifications' && p.action === 'envoyer');
  const [notifications, setNotifications] = useState<NotificationRow[]>(DEMO_NOTIFICATIONS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<NotificationRow | null>(null);

  // Envoi manuel.
  const [sendOpen, setSendOpen] = useState(false);
  const [sendTemplate, setSendTemplate] = useState('relance_echeance_j3');
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendType, setSendType] = useState('client');
  const [sendBusy, setSendBusy] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendDone, setSendDone] = useState<string | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const list: ApiNotification[] = await fetchNotifications();
        setNotifications(
          list.map(n => ({
            id: n.id,
            templateId: n.templateId,
            recipientType: n.recipientType,
            recipientId: n.recipientId,
            recipient: `${n.recipientType} · ${String(n.recipientId).slice(0, 8)}`,
            status: n.status,
            sentAt: new Date(n.createdAt).toLocaleString('fr-FR'),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Impossible de charger les notifications.'
        );
      }
    })();
  }, [isDemo]);

  const send = async () => {
    if (isDemo) {
      setSendDone('Notification envoyée (démo).');
      setSendOpen(false);
      return;
    }
    if (!sendRecipient.trim()) {
      setSendError('Destinataire requis.');
      return;
    }
    setSendBusy(true);
    setSendError(null);
    try {
      await sendNotificationApi({
        templateCode: sendTemplate,
        recipientType: sendType,
        recipientId: sendRecipient.trim(),
      });
      setSendDone('Notification envoyée.');
      setSendOpen(false);
      const list: ApiNotification[] = await fetchNotifications();
      setNotifications(
        list.map(n => ({
          id: n.id,
          templateId: n.templateId,
          recipientType: n.recipientType,
          recipientId: n.recipientId,
          recipient: `${n.recipientType} · ${String(n.recipientId).slice(0, 8)}`,
          status: n.status,
          sentAt: new Date(n.createdAt).toLocaleString('fr-FR'),
        }))
      );
    } catch (err) {
      setSendError(err instanceof ApiError ? err.message : 'Envoi impossible.');
    } finally {
      setSendBusy(false);
    }
  };

  const columns: Column<NotificationRow>[] = [
    {
      key: 'id',
      header: 'Référence',
      render: row => <span className="font-mono text-sm">{row.id}</span>,
    },
    { key: 'recipient', header: 'Destinataire', render: row => row.recipient },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={statusTone[row.status] ?? 'neutral'}>
          {statusLabel[row.status] ?? row.status}
        </Badge>
      ),
    },
    {
      key: 'sentAt',
      header: 'Envoi',
      align: 'right',
      render: row => <span className="tabular">{row.sentAt}</span>,
    },
  ];

  const envoyees = notifications.filter(n => n.status === 'envoyee').length;
  const echouees = notifications.filter(n => n.status === 'echouee').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Administration"
        title="Notifications"
        description="Centre de notifications — envois multi-canaux et traçabilité (SP2-T4)."
      />

      {error ? (
        <p
          role="alert"
          className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
        >
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Notifications"
          value={String(notifications.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Envoyées" value={String(envoyees)} tone="success" />
        <StatCard label="Échouées" value={String(echouees)} tone="danger" />
        <StatCard
          label="Canal"
          value={isDemo ? 'SMS · Email · In-app' : '—'}
          hint={isDemo ? 'canaux configurés' : 'non exposé par l’API'}
          tone="neutral"
        />
      </div>

      <Card
        title="Envois récents"
        subtitle={liveLoaded ? 'Données API' : 'Démonstration'}
        actions={
          (isDemo || canSend) && (
            <Button size="sm" onClick={() => setSendOpen(true)}>
              Envoyer une notification
            </Button>
          )
        }
      >
        <DataTable
          columns={columns}
          data={notifications}
          rowKey={r => r.id}
          onRowClick={row => setSelected(row)}
        />
      </Card>

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? `Notification ${selected.id}` : ''}
        description={selected ? selected.recipient : ''}
        footer={
          <Button variant="secondary" onClick={() => setSelected(null)}>
            Fermer
          </Button>
        }
      >
        {selected ? (
          <div className="space-y-2 text-sm">
            <p>
              <span className="text-slate-400">Destinataire :</span> {selected.recipient}
            </p>
            <p>
              <span className="text-slate-400">Type :</span> {selected.recipientType}
            </p>
            {selected.templateId ? (
              <p>
                <span className="text-slate-400">Template :</span>{' '}
                <span className="font-mono">{selected.templateId}</span>
              </p>
            ) : null}
            <p>
              <span className="text-slate-400">Statut :</span>{' '}
              <Badge tone={statusTone[selected.status] ?? 'neutral'}>
                {statusLabel[selected.status] ?? selected.status}
              </Badge>
            </p>
            <p>
              <span className="text-slate-400">Envoyé le :</span> {selected.sentAt}
            </p>
          </div>
        ) : null}
      </Modal>

      {/* Envoi manuel */}
      <Modal
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        title="Envoyer une notification"
        description="Template de relance ou d'information, expédié au destinataire indiqué."
        footer={
          <>
            <Button variant="secondary" onClick={() => setSendOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={sendBusy} disabled={sendBusy} onClick={() => void send()}>
              Envoyer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {sendError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {sendError}
            </p>
          ) : null}
          {sendDone ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              {sendDone}
            </p>
          ) : null}
          <Select
            label="Template"
            value={sendTemplate}
            onChange={e => setSendTemplate(e.target.value)}
            options={[
              { value: 'relance_echeance_j3', label: 'Rappel échéance J-3' },
              { value: 'relance_impaye_j1', label: 'Impayé J+1' },
              { value: 'recu_echeance', label: 'Reçu d’échéance' },
              { value: 'statut_demande', label: 'Statut de demande' },
            ]}
          />
          <Select
            label="Type de destinataire"
            value={sendType}
            onChange={e => setSendType(e.target.value)}
            options={[
              { value: 'client', label: 'Client' },
              { value: 'agent', label: 'Agent' },
              { value: 'caissier', label: 'Caissier' },
            ]}
          />
          <Input
            label="Identifiant destinataire"
            value={sendRecipient}
            onChange={e => setSendRecipient(e.target.value)}
            placeholder="id client / agent"
          />
        </div>
      </Modal>
    </div>
  );
}
