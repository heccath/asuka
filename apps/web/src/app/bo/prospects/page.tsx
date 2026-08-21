// Prospects (SC-BO-06 → 08 — US-C-01 → 07) : file des inscriptions en ligne à
// qualifier — branché sur /api/v1/prospects (prospects.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { Badge, Card, DataTable, Modal, StatCard, type Column } from '../../../components/ui';
import { useSession } from '../../../components/auth/AuthGate';
import { ApiError } from '../../../lib/api';
import { fetchProspects, type ApiKycRow } from '../../../lib/kyc';

interface ProspectRow {
  id: string;
  nom: string;
  phone: string;
  email: string | null;
  structure: string;
  statut: string;
  kyc: string;
  date: string;
}

const DEMO_PROSPECTS: ProspectRow[] = [
  { id: 'PR-201', nom: 'Awa Diallo', phone: '+221 77 111 11 11', email: 'a.diallo@mail.sn', structure: 'Agence Dakar', statut: 'prospect', kyc: 'a_valider', date: '12/08/2026' },
  { id: 'PR-202', nom: 'Moussa Sarr', phone: '+221 77 222 22 22', email: null, structure: 'Agence Pikine', statut: 'prospect_qualifie', kyc: 'valide', date: '11/08/2026' },
];

const STATUS_LABEL: Record<string, string> = {
  prospect: 'Prospect',
  prospect_qualifie: 'Prospect qualifié',
  client: 'Client',
  refuse: 'Refusé',
};

const KYC_LABEL: Record<string, { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = {
  a_valider: { label: 'À valider', tone: 'warning' },
  valide: { label: 'Validé', tone: 'success' },
  pieces_demandees: { label: 'Pièces demandées', tone: 'neutral' },
  refuse: { label: 'Refusé', tone: 'danger' },
};

export default function ProspectsPage() {
  const { isDemo } = useSession();
  const [prospects, setProspects] = useState<ProspectRow[]>(DEMO_PROSPECTS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProspectRow | null>(null);

  useEffect(() => {
    if (isDemo) return;
    (async () => {
      try {
        const list: ApiKycRow[] = await fetchProspects();
        setProspects(
          list.map(p => ({
            id: p.id,
            nom: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim(),
            phone: p.phone ?? '—',
            email: p.email,
            structure: p.structureName ?? '—',
            statut: p.status,
            kyc: p.kycStatus ?? '—',
            date: new Date(p.createdAt).toLocaleDateString('fr-FR'),
          }))
        );
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les prospects.');
      }
    })();
  }, [isDemo]);

  const columns: Column<ProspectRow>[] = [
    { key: 'nom', header: 'Nom', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
    { key: 'phone', header: 'Téléphone', render: row => row.phone },
    { key: 'structure', header: 'Structure', render: row => row.structure },
    { key: 'statut', header: 'Statut', render: row => STATUS_LABEL[row.statut] ?? row.statut },
    {
      key: 'kyc',
      header: 'KYC',
      align: 'center',
      render: row => {
        const meta = KYC_LABEL[row.kyc] ?? { label: row.kyc, tone: 'neutral' as const };
        return <Badge tone={meta.tone}>{meta.label}</Badge>;
      },
    },
    { key: 'date', header: 'Inscrit le', render: row => row.date },
  ];

  const aValider = prospects.filter(p => p.kyc === 'a_valider').length;

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · Clients
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Prospects</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Inscriptions en ligne et dossiers à qualifier (US-C-01 → 07).
        </p>
      </section>

      {error ? (
        <p role="alert" className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Prospects" value={String(prospects.length)} hint={liveLoaded ? 'API' : 'démo'} tone="brand" />
        <StatCard label="À valider (KYC)" value={String(aValider)} tone="warning" />
        <StatCard label="Qualifiés" value={String(prospects.filter(p => p.statut === 'prospect_qualifie').length)} tone="success" />
        <StatCard label="Refusés" value={String(prospects.filter(p => p.statut === 'refuse').length)} tone="danger" />
      </div>

      <Card title="File des prospects" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={prospects}
          rowKey={r => r.id}
          emptyMessage="Aucun prospect."
          onRowClick={row => setSelected(row)}
        />
      </Card>

      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected ? selected.nom : ''}
        description={selected ? `Prospect ${selected.id.slice(0, 8)}` : ''}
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
            <p><span className="text-slate-500">Téléphone :</span> {selected.phone}</p>
            {selected.email ? <p><span className="text-slate-500">Email :</span> {selected.email}</p> : null}
            <p><span className="text-slate-500">Structure :</span> {selected.structure}</p>
            <p><span className="text-slate-500">Statut :</span> <Badge tone={selected.statut === 'prospect_qualifie' ? 'success' : selected.statut === 'refuse' ? 'danger' : 'neutral'}>{STATUS_LABEL[selected.statut] ?? selected.statut}</Badge></p>
            <p><span className="text-slate-500">KYC :</span> <Badge tone={KYC_LABEL[selected.kyc]?.tone ?? 'neutral'}>{KYC_LABEL[selected.kyc]?.label ?? selected.kyc}</Badge></p>
            <p><span className="text-slate-500">Inscrit le :</span> {selected.date}</p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
