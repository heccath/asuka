'use client';

import { Badge, Card, DataTable, type Column } from '../../../components/ui';

interface NotificationRow {
  id: string;
  title: string;
  channel: 'sms' | 'email' | 'in_app' | 'whatsapp';
  status: 'envoyee' | 'echouee' | 'planifiee';
  recipient: string;
  sentAt: string;
}

const notifications: NotificationRow[] = [
  {
    id: 'N-1042',
    title: 'Rappel échéance J−1 — Awa Diop',
    channel: 'sms',
    status: 'envoyee',
    recipient: '+221 77 123 45 67',
    sentAt: '12/08/2026 08:30',
  },
  {
    id: 'N-1041',
    title: 'Statut de demande — Oumar Sarr',
    channel: 'in_app',
    status: 'envoyee',
    recipient: 'Oumar Sarr',
    sentAt: '12/08/2026 08:12',
  },
  {
    id: 'N-1038',
    title: 'Impayé J+1 — Fatou Ba',
    channel: 'sms',
    status: 'echouee',
    recipient: '+221 76 555 12 34',
    sentAt: '11/08/2026 17:45',
  },
  {
    id: 'N-1035',
    title: 'Reçu d’échéance — Moussa Kane',
    channel: 'email',
    status: 'envoyee',
    recipient: 'm.kane@example.sn',
    sentAt: '11/08/2026 10:02',
  },
  {
    id: 'N-1030',
    title: 'Campagne d’information — nouveau produit',
    channel: 'whatsapp',
    status: 'planifiee',
    recipient: 'Groupe Commerce',
    sentAt: '—',
  },
];

const channelLabel: Record<NotificationRow['channel'], string> = {
  sms: 'SMS',
  email: 'Email',
  in_app: 'In-app',
  whatsapp: 'WhatsApp',
};

const channelTone: Record<NotificationRow['channel'], 'info' | 'neutral' | 'brand' | 'success'> = {
  sms: 'info',
  email: 'neutral',
  in_app: 'brand',
  whatsapp: 'success',
};

const statusTone: Record<NotificationRow['status'], 'success' | 'danger' | 'warning'> = {
  envoyee: 'success',
  echouee: 'danger',
  planifiee: 'warning',
};

const columns: Column<NotificationRow>[] = [
  {
    key: 'title',
    header: 'Message',
    render: row => <span className="font-medium text-slate-800">{row.title}</span>,
  },
  {
    key: 'channel',
    header: 'Canal',
    render: row => <Badge tone={channelTone[row.channel]}>{channelLabel[row.channel]}</Badge>,
  },
  {
    key: 'status',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={statusTone[row.status]}>{row.status}</Badge>,
  },
  { key: 'recipient', header: 'Destinataire', render: row => <span>{row.recipient}</span> },
  {
    key: 'sentAt',
    header: 'Envoi',
    align: 'right',
    render: row => <span className="tabular">{row.sentAt}</span>,
  },
];

export default function NotificationsPage() {
  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Notifications</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Centre de notifications (SC-BO-47) — moteur multi-canaux SP2-T4 : SMS, email, in-app,
          WhatsApp. Traçabilité complète des envois et des coûts.
        </p>
      </section>

      <Card title="Envois récents" subtitle="5 notifications · filtrables par canal et statut">
        <DataTable columns={columns} data={notifications} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
