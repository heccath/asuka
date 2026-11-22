// Prospects (SC-BO-06 → 08 — US-C-01 → 07) : file des inscriptions en ligne à
// qualifier — branché sur /api/v1/prospects (prospects.lire). Démo en repli.
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import { ClientEditModal } from '../../../components/dossiers/ClientEditModal';
import {
  ActionGroup,
  Badge,
  Button,
  Card,
  DataTable,
  FactRow,
  Input,
  Modal,
  PageHeader,
  PhoneInput,
  RecordPanel,
  Select,
  StatCard,
  isValidPhone,
  type Column,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { convertClientApi, fetchProspects, openDossierApi, type ApiKycRow } from '../../../lib/kyc';
import { fetchStructures } from '../../../lib/structures';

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
  {
    id: 'PR-201',
    nom: 'Awa Diallo',
    phone: '+221 77 111 11 11',
    email: 'a.diallo@mail.sn',
    structure: 'Agence Dakar',
    statut: 'prospect',
    kyc: 'a_valider',
    date: '12/08/2026',
  },
  {
    id: 'PR-202',
    nom: 'Moussa Sarr',
    phone: '+221 77 222 22 22',
    email: null,
    structure: 'Agence Pikine',
    statut: 'prospect_qualifie',
    kyc: 'valide',
    date: '11/08/2026',
  },
];

const STATUS_LABEL: Record<string, string> = {
  prospect: 'Prospect',
  prospect_qualifie: 'Prospect qualifié',
  client: 'Client',
  refuse: 'Refusé',
};

const KYC_LABEL: Record<
  string,
  { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }
> = {
  a_valider: { label: 'À valider', tone: 'warning' },
  valide: { label: 'Validé', tone: 'success' },
  pieces_demandees: { label: 'Pièces demandées', tone: 'neutral' },
  refuse: { label: 'Refusé', tone: 'danger' },
};

export default function ProspectsPage() {
  const { isDemo, permissions } = useSession();
  const canCreer =
    isDemo || permissions.some(p => p.module === 'prospects' && p.action === 'creer');
  const canModifier =
    !isDemo && permissions.some(p => p.module === 'clients' && p.action === 'modifier');
  const [prospects, setProspects] = useState<ProspectRow[]>(DEMO_PROSPECTS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProspectRow | null>(null);
  // Données brutes de l'API — préremplissage de la modale d'édition.
  const [rawRows, setRawRows] = useState<ApiKycRow[]>([]);
  const [editRaw, setEditRaw] = useState<ApiKycRow | null>(null);

  // Conversion prospect → client (US-C-08) : prospect_qualifié + KYC validé.
  const [convId, setConvId] = useState<string | null>(null);
  const [convBusy, setConvBusy] = useState(false);
  const [convError, setConvError] = useState<string | null>(null);

  const canConvertir = (row: ProspectRow): boolean =>
    canModifier && row.statut === 'prospect_qualifie' && row.kyc === 'valide';

  const convertRow = async (row: ProspectRow): Promise<void> => {
    if (isDemo) {
      // Démo : le dossier quitte la file prospects et apparaît côté clients.
      setProspects(prev => prev.filter(p => p.id !== row.id));
      return;
    }
    setConvId(row.id);
    setConvBusy(true);
    try {
      await convertClientApi(row.id);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Conversion impossible.');
    } finally {
      setConvBusy(false);
      setConvId(null);
    }
  };

  const submitConvert = async (): Promise<void> => {
    if (!selected) return;
    setConvBusy(true);
    setConvError(null);
    try {
      await convertRow(selected);
      setSelected(null);
    } catch (err) {
      setConvError(err instanceof ApiError ? err.message : 'Conversion impossible.');
    } finally {
      setConvBusy(false);
    }
  };

  // Création d'un fiche prospect (canal agent — US-C-01/04).
  const [createOpen, setCreateOpen] = useState(false);
  const [cFirstName, setCFirstName] = useState('');
  const [cLastName, setCLastName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cZone, setCZone] = useState('');
  const [cStructureId, setCStructureId] = useState('');
  const [agences, setAgences] = useState<{ value: string; label: string }[]>([]);
  const [cBusy, setCBusy] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  const reload = async (): Promise<void> => {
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
    setRawRows(list);
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        await reload();
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les prospects.');
      }
    })();
  }, [isDemo]);

  const openCreate = (): void => {
    setCFirstName('');
    setCLastName('');
    setCPhone('');
    setCEmail('');
    setCZone('');
    setCStructureId('');
    setCError(null);
    setCreateOpen(true);
    if (isDemo) return;
    // Agences du tenant pour l'affectation optionnelle (0038).
    fetchStructures()
      .then(rows =>
        setAgences(
          rows
            .filter(s => s.type === 'agence' && s.active)
            .map(s => ({ value: s.id, label: s.name }))
        )
      )
      .catch(() => setAgences([]));
  };

  const submitCreate = async (): Promise<void> => {
    if (!cFirstName.trim() || !cLastName.trim()) {
      setCError('Prénom et nom sont requis.');
      return;
    }
    if (!isValidPhone(cPhone)) {
      setCError('Numéro de téléphone invalide — vérifiez le format indiqué sous le champ.');
      return;
    }
    setCBusy(true);
    setCError(null);
    try {
      if (!isDemo) {
        await openDossierApi({
          firstName: cFirstName.trim(),
          lastName: cLastName.trim(),
          phone: cPhone,
          email: cEmail.trim() || undefined,
          zone: cZone.trim() || undefined,
          structureId: cStructureId || undefined,
          onboardingChannel: 'agent',
        });
        await reload();
      } else {
        setProspects(prev => [
          {
            id: `PR-${prev.length + 203}`,
            nom: `${cFirstName} ${cLastName}`.trim(),
            phone: cPhone,
            email: cEmail.trim() || null,
            structure: 'Agence Dakar',
            statut: 'prospect',
            kyc: 'a_valider',
            date: new Date().toLocaleDateString('fr-FR'),
          },
          ...prev,
        ]);
      }
      setCreateOpen(false);
    } catch (err) {
      setCError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setCBusy(false);
    }
  };

  const columns: Column<ProspectRow>[] = [
    {
      key: 'nom',
      header: 'Nom',
      sortable: true,
      render: row => <span className="font-medium">{row.nom}</span>,
    },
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
      <PageHeader
        eyebrow="Back-office · Clients"
        title="Prospects"
        description="Inscriptions en ligne, dossiers guichet/agent et dossiers à qualifier (US-C-01 → 07)."
        actions={
          canCreer ? (
            <Button size="sm" onClick={openCreate}>
              Nouveau prospect
            </Button>
          ) : null
        }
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
          label="Prospects"
          value={String(prospects.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="À valider (KYC)" value={String(aValider)} tone="warning" />
        <StatCard
          label="Qualifiés"
          value={String(prospects.filter(p => p.statut === 'prospect_qualifie').length)}
          tone="success"
        />
        <StatCard
          label="Refusés"
          value={String(prospects.filter(p => p.statut === 'refuse').length)}
          tone="danger"
        />
      </div>

      <Card title="File des prospects" subtitle={liveLoaded ? 'Données API' : 'Démonstration'}>
        <DataTable
          columns={columns}
          data={prospects}
          rowKey={r => r.id}
          emptyMessage="Aucun prospect."
          onRowClick={row => {
            setConvError(null);
            setSelected(row);
          }}
        />
      </Card>

      {selected ? (
        <RecordPanel
          open
          onClose={() => setSelected(null)}
          title={selected.nom}
          subtitle={`Prospect ${selected.id.slice(0, 8)} · ${selected.structure}`}
          tabs={[
            {
              id: 'apercu',
              label: 'Aperçu',
              content: (
                <div className="space-y-6">
                  <dl>
                    <FactRow label="Téléphone">{selected.phone}</FactRow>
                    {selected.email ? <FactRow label="Email">{selected.email}</FactRow> : null}
                    <FactRow label="Structure">{selected.structure}</FactRow>
                    <FactRow label="Inscrit le">{selected.date}</FactRow>
                    <FactRow label="KYC">
                      <Badge tone={KYC_LABEL[selected.kyc]?.tone ?? 'neutral'}>
                        {KYC_LABEL[selected.kyc]?.label ?? selected.kyc}
                      </Badge>
                    </FactRow>
                    <FactRow label="Statut">
                      <Badge
                        tone={
                          selected.statut === 'prospect_qualifie'
                            ? 'success'
                            : selected.statut === 'refuse'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {STATUS_LABEL[selected.statut] ?? selected.statut}
                      </Badge>
                    </FactRow>
                  </dl>
                  {canModifier ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setEditRaw(rawRows.find(r => r.id === selected.id) ?? null)}
                    >
                      Modifier les informations
                    </Button>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <div className="space-y-8">
                  <ActionGroup
                    title="Parcours"
                    items={[
                      {
                        label: 'Qualifier en client',
                        description: canConvertir(selected)
                          ? 'Le prospect devient client. Possible seulement KYC validé.'
                          : 'Disponible une fois le prospect qualifié et le KYC validé.',
                        disabled: !canConvertir(selected) || convBusy,
                        onClick: () => void submitConvert(),
                      },
                    ]}
                  />
                  <ActionGroup
                    title="Dossier"
                    items={[
                      {
                        label: 'Modifier les informations',
                        description: 'Nom, téléphone, email et structure de rattachement.',
                        disabled: !canModifier,
                        onClick: () => setEditRaw(rawRows.find(r => r.id === selected.id) ?? null),
                      },
                    ]}
                  />
                  {convError ? (
                    <p
                      role="alert"
                      className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {convError}
                    </p>
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      ) : null}

      {/* Modification d'un dossier (identité + agence) */}
      <ClientEditModal
        dossier={editRaw}
        onClose={() => setEditRaw(null)}
        onSaved={() => reload()}
      />

      {/* Nouveau prospect (canal agent) */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouveau prospect"
        description="Fiche saisie par l'agent — le dossier naît « prospect », KYC à valider."
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={cBusy} disabled={cBusy} onClick={() => void submitCreate()}>
              Créer la fiche
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {cError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {cError}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Prénom"
              value={cFirstName}
              onChange={e => setCFirstName(e.target.value)}
              placeholder="Awa"
            />
            <Input
              label="Nom"
              value={cLastName}
              onChange={e => setCLastName(e.target.value)}
              placeholder="Diallo"
            />
          </div>
          <PhoneInput label="Téléphone" value={cPhone} onChange={setCPhone} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Email (optionnel)"
              type="email"
              value={cEmail}
              onChange={e => setCEmail(e.target.value)}
              placeholder="awa@mail.sn"
            />
            <Input
              label="Zone (optionnel — affectation auto)"
              value={cZone}
              onChange={e => setCZone(e.target.value)}
              placeholder="Pikine"
            />
          </div>
          <Select
            label="Agence de rattachement"
            value={cStructureId}
            onChange={e => setCStructureId(e.target.value)}
            options={[{ value: '', label: '— Affectation automatique par zone —' }, ...agences]}
            hint="Optionnel — le dossier peut rester sans agence."
          />
        </div>
      </Modal>
    </div>
  );
}
