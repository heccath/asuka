// Liste des clients (SC-BO-06 — Sprint 3-4) : clients KYC validés branchés sur
// /api/v1/clients (clients.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { Badge, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchClients, type ApiKycRow } from '../../../lib/kyc';

interface ClientRow {
  id: string;
  nom: string;
  telephone: string;
  email: string | null;
  structure: string;
  kyc: string;
  status: string;
  date: string;
}

const DEMO_CLIENTS: ClientRow[] = [
  { id: 'CL-101', nom: 'DIALLO Awa', telephone: '+221 77 111 11 11', email: 'a.diallo@mail.sn', structure: 'Agence Dakar', kyc: 'valide', status: 'actif', date: '12/08/2026' },
  { id: 'CL-102', nom: 'SARR Aïssatou', telephone: '+221 77 222 22 22', email: null, structure: 'Agence Pikine', kyc: 'valide', status: 'actif', date: '11/08/2026' },
];

const KYC_META: Record<string, { label: string; tone: 'success' | 'neutral' | 'warning' | 'danger' }> = {
  valide: { label: 'KYC validé', tone: 'success' },
  a_valider: { label: 'À valider', tone: 'warning' },
  pieces_demandees: { label: 'Pièces demandées', tone: 'neutral' },
  refuse: { label: 'Refusé', tone: 'danger' },
};

export default function ClientsPage() {
  const { isDemo } = useSession();
  const [clients, setClients] = useState<ClientRow[]>(DEMO_CLIENTS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ClientRow | null>(null);

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      try {
        const list: ApiKycRow[] = await fetchClients();
        setClients(
          list.map(c => ({
            id: c.id,
            nom: `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim(),
            telephone: c.phone ?? '—',
            email: c.email,
            structure: c.structureName ?? '—',
            kyc: c.kycStatus ?? '—',
            status: c.status,
            date: new Date(c.createdAt).toLocaleDateString('fr-FR'),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les clients.');
      }
    })();
  }, [isDemo]);

  const columns: Column<ClientRow>[] = [
    { key: 'nom', header: 'Client', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
    { key: 'telephone', header: 'Téléphone', render: row => row.telephone },
    { key: 'structure', header: 'Agence', render: row => row.structure },
    {
      key: 'kyc',
      header: 'KYC',
      align: 'center',
      render: row => {
        const meta = KYC_META[row.kyc] ?? { label: row.kyc, tone: 'neutral' as const };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    { key: 'date', header: 'Enregistré le', render: row => row.date },
  ];

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · Clients
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Clients</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Clients KYC validés de l&apos;opérateur (US-C-05 → 07).
        </p>
      </section>

      {error ? (
        <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Clients" value={String(clients.length)} hint={liveLoaded ? 'API' : 'démo'} tone="brand" />
        <StatCard label="KYC validé" value={String(clients.filter(c => c.kyc === 'valide').length)} tone="success" />
        <StatCard label="À valider" value={String(clients.filter(c => c.kyc === 'a_valider').length)} tone="warning" />
        <StatCard label="Structures" value={String(new Set(clients.map(c => c.structure)).size)} tone="neutral" />
      </div>

      <Card title="Clients" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={clients}
          rowKey={r => r.id}
          emptyMessage="Aucun client — le premier client est créé après validation KYC d'un prospect."
          onRowClick={row => setSelected(row)}
        />
      </Card>

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? selected.nom : ''}
        description={selected ? `Client ${selected.id.slice(0, 8)}` : ''}
        footer={
          <button
            type="button"
            onClick={() => setSelected(null)}
            className="rounded-xl bg-slate-100 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-200"
          >
            Fermer
          </button>
        }
      >
        {selected ? (
          <div className="space-y-2 text-sm">
            <p><span className="text-slate-500">Téléphone :</span> {selected.telephone}</p>
            {selected.email ? <p><span className="text-slate-500">Email :</span> {selected.email}</p> : null}
            <p><span className="text-slate-500">Agence :</span> {selected.structure}</p>
            <p><span className="text-slate-500">KYC :</span> <Badge tone={KYC_META[selected.kyc]?.tone ?? 'neutral'}>{KYC_META[selected.kyc]?.label ?? selected.kyc}</Badge></p>
            <p><span className="text-slate-500">Statut :</span> <Badge tone={selected.status === 'actif' ? 'success' : 'danger'}>{selected.status}</Badge></p>
            <p><span className="text-slate-500">Enregistré :</span> {selected.date}</p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
