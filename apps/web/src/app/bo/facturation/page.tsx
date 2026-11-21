// Facturation opérateur (US-P-19 → 21, D10d) : factures, détail (lignes et
// règlements), consommation facturée et consommation du mois. Lecture seule,
// 100 % API ; les données fictives ne servent qu'à « Explorer la démo ».
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Modal,
  PageHeader,
  StatCard,
  Tabs,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import {
  fetchConsumption,
  fetchInvoiceDetail,
  fetchInvoices,
  type ApiConsumption,
  type ApiConsumptionLine,
  type ApiInvoice,
  type ApiInvoiceDetail,
} from '../../../lib/billing';

const DEMO_INVOICES: ApiInvoice[] = [
  {
    id: 'F-1',
    period: '2026-07',
    status: 'payee',
    amount: '302350',
    amount_paid: '302350',
    created_at: '',
  },
  {
    id: 'F-2',
    period: '2026-06',
    status: 'payee',
    amount: '311875',
    amount_paid: '311875',
    created_at: '',
  },
  {
    id: 'F-3',
    period: '2026-05',
    status: 'partielle',
    amount: '322150',
    amount_paid: '200000',
    created_at: '',
  },
];

const STATUS_META: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  payee: { label: 'Payée', tone: 'success' },
  partielle: { label: 'Partielle', tone: 'warning' },
  emise: { label: 'Émise', tone: 'neutral' },
  impayee: { label: 'Impayée', tone: 'danger' },
};

const TYPE_LABELS: Record<string, string> = {
  abonnement: 'Abonnement',
  sms: 'SMS',
  transactions: 'Transactions',
};

const METHOD_LABELS: Record<string, string> = {
  mobile_money: 'Mobile money',
  virement: 'Virement',
  especes: 'Espèces',
  carte: 'Carte',
};

function fmt(value: string | number): string {
  return Number(value).toLocaleString('fr-FR') + ' FCFA';
}

export default function FacturationPage() {
  const { isDemo } = useSession();
  const [liveInvoices, setInvoices] = useState<ApiInvoice[]>([]);
  const [consumption, setConsumption] = useState<ApiConsumption | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApiInvoiceDetail | null>(null);

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        const [list, conso] = await Promise.all([fetchInvoices(), fetchConsumption()]);
        setInvoices(list);
        setConsumption(conso);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Facturation indisponible.');
      } finally {
        setLoading(false);
      }
    })();
  }, [isDemo]);

  async function openInvoice(id: string): Promise<void> {
    if (isDemo) return;
    try {
      setDetail(await fetchInvoiceDetail(id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Détail indisponible.');
    }
  }

  const invoices = isDemo ? DEMO_INVOICES : liveInvoices;

  const columns: Column<ApiInvoice>[] = [
    {
      key: 'period',
      header: 'Période',
      render: row => <span className="font-medium">{row.period}</span>,
    },
    { key: 'amount', header: 'Montant', align: 'right', render: row => fmt(row.amount) },
    { key: 'amount_paid', header: 'Réglé', align: 'right', render: row => fmt(row.amount_paid) },
    {
      key: 'status',
      header: 'Statut',
      align: 'center',
      render: row => {
        const meta = STATUS_META[row.status] ?? STATUS_META.emise;
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    {
      key: 'detail',
      header: '',
      align: 'right',
      render: row =>
        isDemo ? null : (
          <Button size="sm" variant="ghost" onClick={() => void openInvoice(row.id)}>
            Détail
          </Button>
        ),
    },
  ];

  const consumptionColumns: Column<ApiConsumptionLine>[] = [
    { key: 'period', header: 'Période', render: l => l.period },
    { key: 'type', header: 'Nature', render: l => TYPE_LABELS[l.type] ?? l.type },
    { key: 'qty', header: 'Quantité', align: 'right', render: l => l.qty.toLocaleString('fr-FR') },
    { key: 'amount', header: 'Montant', align: 'right', render: l => fmt(l.amount) },
  ];

  const total = invoices.reduce((s, i) => s + Number(i.amount), 0);
  const paid = invoices.reduce((s, i) => s + Number(i.amount_paid), 0);
  const impayees = invoices.filter(i => i.status !== 'payee').length;
  const live = consumption?.currentMonth;
  const smsLive = live?.byChannel.find(c => c.channel === 'sms');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Facturation"
        description="Abonnement, SMS et transactions de la plateforme (US-P-19 → 21)."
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
          label="Factures"
          value={String(invoices.length)}
          hint={isDemo ? 'démo' : undefined}
          tone="brand"
        />
        <StatCard label="Total facturé" value={fmt(total)} tone="neutral" />
        <StatCard label="Total réglé" value={fmt(paid)} tone="success" />
        <StatCard
          label="À régler"
          value={String(impayees)}
          hint="factures non soldées"
          tone="danger"
        />
      </div>

      <Tabs
        ariaLabel="Facturation"
        tabs={[
          {
            id: 'factures',
            label: 'Factures',
            content: (
              <Card title="Factures">
                <DataTable
                  columns={columns}
                  data={invoices}
                  rowKey={r => r.id}
                  loading={loading && !isDemo}
                  emptyMessage="Aucune facture."
                />
              </Card>
            ),
          },
          {
            id: 'consommation',
            label: 'Consommation',
            content: isDemo ? (
              <Card title="Consommation">
                <p className="text-muted text-sm">Disponible avec une session réelle.</p>
              </Card>
            ) : (
              <div className="space-y-4">
                <Card
                  title={`Mois en cours${live ? ` (${live.period})` : ''}`}
                  subtitle="Envois comptabilisés avant facturation"
                >
                  {live && live.byChannel.length > 0 ? (
                    <ul className="space-y-1 text-sm">
                      {live.byChannel.map(c => (
                        <li key={c.channel}>
                          <span className="font-medium uppercase">{c.channel}</span> : {c.count}{' '}
                          envois, {fmt(c.cost)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted text-sm">Aucun envoi ce mois-ci.</p>
                  )}
                  {smsLive ? (
                    <p className="text-muted mt-2 text-xs">SMS du mois : {smsLive.count} envois.</p>
                  ) : null}
                </Card>
                <Card
                  title="Consommation facturée"
                  subtitle="Abonnement, SMS et transactions par période"
                >
                  <DataTable
                    columns={consumptionColumns}
                    data={consumption?.consumption ?? []}
                    rowKey={l => `${l.period}-${l.type}`}
                    loading={loading}
                    emptyMessage="Aucune consommation facturée."
                  />
                </Card>
              </div>
            ),
          },
        ]}
      />

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail ? `Facture ${detail.invoice.period}` : ''}
        description={
          detail
            ? `${fmt(detail.invoice.amount_paid)} réglés sur ${fmt(detail.invoice.amount)}`
            : undefined
        }
        footer={<Button onClick={() => setDetail(null)}>Fermer</Button>}
      >
        {detail ? (
          <div className="space-y-4 text-sm">
            <section>
              <h4 className="text-ink mb-1 font-semibold">Lignes</h4>
              {detail.lines.length === 0 ? (
                <p className="text-muted">Aucune ligne.</p>
              ) : (
                <ul className="space-y-1">
                  {detail.lines.map(l => (
                    <li key={l.id} className="flex justify-between gap-3">
                      <span>
                        {TYPE_LABELS[l.type] ?? l.type} — {l.qty} × {fmt(l.unit_price)}
                      </span>
                      <span className="tabular">{fmt(l.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h4 className="text-ink mb-1 font-semibold">Règlements</h4>
              {detail.payments.length === 0 ? (
                <p className="text-muted">Aucun règlement.</p>
              ) : (
                <ul className="space-y-1">
                  {detail.payments.map(p => (
                    <li key={p.id} className="flex justify-between gap-3">
                      <span>
                        {new Date(p.paid_at).toLocaleDateString('fr-FR')} —{' '}
                        {METHOD_LABELS[p.method] ?? p.method}
                        {p.reference ? ` (${p.reference})` : ''}
                      </span>
                      <span className="tabular">{fmt(p.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
