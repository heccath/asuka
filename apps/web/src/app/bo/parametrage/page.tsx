// Paramètres (SC-BO-paramétrage — Phase C) : configuration de l'opérateur,
// accessible au DG ET au super admin plateforme (RG-1 du plan). Produits
// (créer/modifier/suspendre/versionner), paramètres financiers, structures et
// règles métier éditables en modale. Données de démonstration — branchement
// sur /api/v1/products/* en Phase E.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Input, Modal, Select, type Column } from '../../../components/ui';
import { DetailGrid, IconAction } from '../../../components/ui/DetailGrid';

interface ProduitRow {
  id: string;
  code: string;
  nom: string;
  taux: string;
  duree: string;
  statut: 'actif' | 'inactif';
}

interface StructureRow {
  id: string;
  nom: string;
  type: string;
  zone: string;
  equipe: number;
}

const PRODUITS_INITIAUX: ProduitRow[] = [
  { id: 'PRD-1', code: 'MCI-01', nom: 'Crédit commerce', taux: '24 % dégressif', duree: '1 à 12 mois', statut: 'actif' },
  { id: 'PRD-2', code: 'MCI-02', nom: 'Micro-entreprise', taux: '22 % dégressif', duree: '1 à 18 mois', statut: 'actif' },
  { id: 'PRD-3', code: 'GRP-01', nom: 'Crédit groupe', taux: '20 % dégressif', duree: '1 à 12 mois', statut: 'actif' },
  { id: 'PRD-4', code: 'EPG-01', nom: 'Épargne garantie', taux: '—', duree: '6 à 24 mois', statut: 'inactif' },
];

const STRUCTURES_INITIALES: StructureRow[] = [
  { id: 'ST-1', nom: 'Siège — Dakar Plateau', type: 'Siège', zone: 'Dakar', equipe: 14 },
  { id: 'ST-2', nom: 'Agence Dakar — Médina', type: 'Agence', zone: 'Dakar', equipe: 12 },
  { id: 'ST-3', nom: 'Agence Pikine', type: 'Agence', zone: 'Pikine', equipe: 9 },
  { id: 'ST-4', nom: 'Agence Thiès', type: 'Agence', zone: 'Thiès', equipe: 7 },
];

const PREFERENCES_INITIALES: [string, string][] = [
  ['Devise', 'FCFA (XOF)'],
  ['Pays', 'Sénégal'],
  ['Fuseau horaire', 'UTC+0 (Dakar)'],
  ['Format de date', 'JJ/MM/AAAA'],
  ['Seuil double validation', '250 000 FCFA'],
];

const REGLES_INITIALES: [string, string][] = [
  ['Plafond de caisse', '3 000 000 FCFA'],
  ['Relance impayé J+1', 'SMS automatique'],
  ['Escalade recouvrement', 'J+1 SMS · J+3 appel · J+7 lettre'],
  ['Grille 5 C', 'Actif (évaluation indicative)'],
  ['Double validation OTP', 'Obligatoire'],
];

type ProductModal =
  | { mode: 'create' }
  | { mode: 'edit' | 'version'; row: ProduitRow }
  | null;

export default function ParametragePage() {
  const [produits, setProduits] = useState<ProduitRow[]>(PRODUITS_INITIAUX);
  const [structures, setStructures] = useState<StructureRow[]>(STRUCTURES_INITIALES);
  const preferences = PREFERENCES_INITIALES;
  const regles = REGLES_INITIALES;

  const [productModal, setProductModal] = useState<ProductModal>(null);
  const [productSent, setProductSent] = useState(false);
  const [code, setCode] = useState('');
  const [nom, setNom] = useState('');
  const [taux, setTaux] = useState('');
  const [duree, setDuree] = useState('');
  const [versionNote, setVersionNote] = useState('');

  const [structureModal, setStructureModal] = useState<'create' | StructureRow | null>(null);
  const [structureSent, setStructureSent] = useState(false);
  const [structureNom, setStructureNom] = useState('');
  const [structureType, setStructureType] = useState('agence');
  const [structureZone, setStructureZone] = useState('');

  const [prefModal, setPrefModal] = useState(false);
  const [regleModal, setRegleModal] = useState(false);
  const [prefSent, setPrefSent] = useState(false);
  const [regleSent, setRegleSent] = useState(false);

  const openProductModal = (m: ProductModal) => {
    setProductModal(m);
    setProductSent(false);
    setVersionNote('');
    if (m?.mode === 'create') {
      setCode('');
      setNom('');
      setTaux('');
      setDuree('');
    } else if (m && m.mode === 'edit') {
      setCode(m.row.code);
      setNom(m.row.nom);
      setTaux(m.row.taux);
      setDuree(m.row.duree);
    }
  };

  const saveProduct = () => {
    if (productModal?.mode === 'create') {
      setProduits(prev => [
        ...prev,
        {
          id: `PRD-${prev.length + 1}`,
          code: code || `PRD-${prev.length + 1}`,
          nom: nom || 'Nouveau produit',
          taux: taux || '—',
          duree: duree || '—',
          statut: 'actif',
        },
      ]);
    } else if (productModal?.mode === 'edit') {
      setProduits(prev =>
        prev.map(p =>
          p.id === productModal.row.id
            ? {
                ...p,
                code: code || p.code,
                nom: nom || p.nom,
                taux: taux || p.taux,
                duree: duree || p.duree,
              }
            : p
        )
      );
    }
    setProductSent(true);
    setTimeout(() => setProductModal(null), 1200);
  };

  const toggleProduit = (row: ProduitRow) => {
    setProduits(prev =>
      prev.map(p => (p.id === row.id ? { ...p, statut: p.statut === 'actif' ? 'inactif' : 'actif' } : p))
    );
  };

  const openStructureModal = (m: 'create' | StructureRow) => {
    setStructureModal(m);
    setStructureSent(false);
    setStructureNom(m === 'create' ? '' : m.nom);
    setStructureType(m === 'create' ? 'agence' : m.type.toLowerCase());
    setStructureZone(m === 'create' ? '' : m.zone);
  };

  const saveStructure = () => {
    if (structureModal === 'create') {
      setStructures(prev => [
        ...prev,
        {
          id: `ST-${prev.length + 1}`,
          nom: structureNom || 'Nouvelle structure',
          type: structureType === 'siege' ? 'Siège' : structureType === 'point' ? 'Point de service' : 'Agence',
          zone: structureZone || '—',
          equipe: 0,
        },
      ]);
    } else if (structureModal) {
      setStructures(prev =>
        prev.map(s =>
          s.id === structureModal.id
            ? {
                ...s,
                nom: structureNom || s.nom,
                type: structureType === 'siege' ? 'Siège' : structureType === 'point' ? 'Point de service' : 'Agence',
                zone: structureZone || s.zone,
              }
            : s
        )
      );
    }
    setStructureSent(true);
    setTimeout(() => setStructureModal(null), 1200);
  };

  const produitColumns: Column<ProduitRow>[] = [
    { key: 'code', header: 'Code', render: row => <span className="tabular text-xs">{row.code}</span> },
    { key: 'nom', header: 'Produit', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
    { key: 'taux', header: 'Taux', render: row => row.taux },
    { key: 'duree', header: 'Durée', render: row => row.duree },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={row.statut === 'actif' ? 'success' : 'neutral'}>
          {row.statut === 'actif' ? 'Actif' : 'Inactif'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <span className="flex items-center justify-end gap-0.5">
          <IconAction label={`Modifier ${row.nom}`} onClick={() => openProductModal({ mode: 'edit', row })}>
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path d="m5.43 12.26 7.24-7.24a1.5 1.5 0 0 1 2.12 0l1.19 1.19a1.5 1.5 0 0 1 0 2.12l-7.24 7.24a1.5 1.5 0 0 1-.9.44l-2.8.46a.5.5 0 0 1-.58-.58l.46-2.8c.04-.34.18-.65.4-.9l.11.07Z" />
            </svg>
          </IconAction>
          <IconAction
            label={row.statut === 'actif' ? `Suspendre ${row.nom}` : `Réactiver ${row.nom}`}
            onClick={() => toggleProduit(row)}
          >
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M10 2a.75.75 0 0 1 .75.75v6.94l1.97-1.97a.75.75 0 1 1 1.06 1.06l-3.25 3.25a.75.75 0 0 1-1.06 0L6.22 8.78a.75.75 0 1 1 1.06-1.06l1.97 1.97V2.75A.75.75 0 0 1 10 2ZM4 13.25a.75.75 0 0 1 .75.75v1.25c0 .14.11.25.25.25h10a.25.25 0 0 0 .25-.25V14a.75.75 0 0 1 1.5 0v1.25A1.75 1.75 0 0 1 15 17H5a1.75 1.75 0 0 1-1.75-1.75V14A.75.75 0 0 1 4 13.25Z"
                clipRule="evenodd"
              />
            </svg>
          </IconAction>
          <IconAction label={`Versionner ${row.nom}`} onClick={() => openProductModal({ mode: 'version', row })}>
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path
                fillRule="evenodd"
                d="M12.23 5.31a4.75 4.75 0 1 1 2.46 6.6v.34a1.75 1.75 0 0 1-3.5 0v-.34a4.75 4.75 0 0 1 1.04-6.6ZM7.77 5.31A4.75 4.75 0 1 1 5.31 11.9 4.75 4.75 0 0 1 7.77 5.3ZM10 3.75a.75.75 0 0 0-.75-.75H3a.75.75 0 0 0 0 1.5h6.25a.75.75 0 0 0 .75-.75Zm0 9.5a.75.75 0 0 0-.75-.75H3a.75.75 0 0 0 0 1.5h6.25a.75.75 0 0 0 .75-.75Zm7.75 0a.75.75 0 0 0-.75-.75h-2.1a.75.75 0 0 0 0 1.5h2.1a.75.75 0 0 0 .75-.75Z"
                clipRule="evenodd"
              />
            </svg>
          </IconAction>
        </span>
      ),
    },
  ];

  const structureColumns: Column<StructureRow>[] = [
    { key: 'nom', header: 'Structure', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
    { key: 'type', header: 'Type', render: row => row.type },
    { key: 'zone', header: 'Zone', render: row => row.zone },
    { key: 'equipe', header: 'Équipe', align: 'center', render: row => row.equipe + ' pers.' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => (
        <IconAction label={`Modifier ${row.nom}`} onClick={() => openStructureModal(row)}>
          <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
            <path d="m5.43 12.26 7.24-7.24a1.5 1.5 0 0 1 2.12 0l1.19 1.19a1.5 1.5 0 0 1 0 2.12l-7.24 7.24a1.5 1.5 0 0 1-.9.44l-2.8.46a.5.5 0 0 1-.58-.58l.46-2.8c.04-.34.18-.65.4-.9l.11.07Z" />
          </svg>
        </IconAction>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Paramètres</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Configuration de l&apos;opérateur — produits, structures, préférences et règles métier
          (accessible au directeur et au super admin).
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Produits de crédit"
          subtitle="Paramètres et frais par produit — versions sans casser les contrats"
          actions={
            <Button size="sm" onClick={() => openProductModal({ mode: 'create' })}>
              Nouveau produit
            </Button>
          }
        >
          <DataTable columns={produitColumns} data={produits} rowKey={r => r.id} />
        </Card>

        <Card
          title="Structures"
          subtitle="Siège et agences de l'opérateur"
          actions={
            <Button size="sm" variant="secondary" onClick={() => openStructureModal('create')}>
              Ajouter une structure
            </Button>
          }
        >
          <DataTable columns={structureColumns} data={structures} rowKey={r => r.id} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Préférences générales"
          subtitle="Devise, fuseau, formats"
          actions={
            <Button size="sm" variant="secondary" onClick={() => setPrefModal(true)}>
              Modifier
            </Button>
          }
        >
          <DetailGrid items={preferences} />
        </Card>

        <Card
          title="Règles métier"
          subtitle="Plafonds, relances, escalade"
          actions={
            <Button size="sm" variant="secondary" onClick={() => setRegleModal(true)}>
              Modifier
            </Button>
          }
        >
          <DetailGrid items={regles} />
        </Card>
      </div>

      {/* Modale produit (créer / modifier / versionner) */}
      <Modal
        open={productModal !== null}
        onClose={() => setProductModal(null)}
        title={
          productModal?.mode === 'create'
            ? 'Nouveau produit'
            : productModal?.mode === 'version'
              ? `Nouvelle version — ${productModal.row.nom}`
              : `Modifier — ${productModal?.mode === 'edit' ? productModal.row.nom : ''}`
        }
        description={
          productModal?.mode === 'version'
            ? 'Une version ne casse jamais les contrats existants (products.md).'
            : 'Le catalogue est configurable par le directeur et le super admin.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setProductModal(null)}>
              Annuler
            </Button>
            <Button
              disabled={productModal?.mode !== 'version' && !nom.trim()}
              onClick={saveProduct}
            >
              {productModal?.mode === 'version' ? 'Créer la version' : 'Enregistrer'}
            </Button>
          </>
        }
      >
        {productModal ? (
          <div className="space-y-4">
            {productSent ? (
              <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
                {productModal.mode === 'version'
                  ? `Version V2 créée pour ${productModal.row.nom} — contrats existants conservés sur V1.`
                  : productModal.mode === 'create'
                    ? 'Produit créé — disponible pour les prochaines demandes.'
                    : 'Produit modifié — changement tracé dans l’audit.'}
              </p>
            ) : null}
            {productModal.mode === 'version' ? (
              <div className="space-y-4">
                <DetailGrid
                  items={[
                    ['Produit', productModal.row.nom],
                    ['Version actuelle', 'V1'],
                    ['Taux actuel', productModal.row.taux],
                    ['Durée actuelle', productModal.row.duree],
                  ]}
                />
                <Input
                  label="Note de version"
                  placeholder="ex. Ajustement du taux au 01/09/2026…"
                  value={versionNote}
                  onChange={e => setVersionNote(e.target.value)}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input label="Code" placeholder="ex. MCI-03" value={code} onChange={e => setCode(e.target.value)} />
                  <Input label="Nom du produit" placeholder="ex. Crédit équipement" value={nom} onChange={e => setNom(e.target.value)} />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input label="Taux" placeholder="ex. 24 % dégressif" value={taux} onChange={e => setTaux(e.target.value)} />
                  <Input label="Durée" placeholder="ex. 1 à 12 mois" value={duree} onChange={e => setDuree(e.target.value)} />
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Modale structure */}
      <Modal
        open={structureModal !== null}
        onClose={() => setStructureModal(null)}
        title={structureModal === 'create' ? 'Ajouter une structure' : structureModal ? `Modifier — ${structureModal.nom}` : ''}
        description="Le rattachement des équipes se fait depuis Utilisateurs."
        footer={
          <>
            <Button variant="secondary" onClick={() => setStructureModal(null)}>
              Annuler
            </Button>
            <Button disabled={!structureNom.trim()} onClick={saveStructure}>
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {structureSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Structure enregistrée — changement tracé dans l&apos;audit.
            </p>
          ) : null}
          <Input
            label="Nom"
            placeholder="ex. Agence Kaolack"
            value={structureNom}
            onChange={e => setStructureNom(e.target.value)}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Type"
              value={structureType}
              onChange={e => setStructureType(e.target.value)}
              options={[
                { value: 'siege', label: 'Siège' },
                { value: 'agence', label: 'Agence' },
                { value: 'point', label: 'Point de service' },
              ]}
            />
            <Input
              label="Zone"
              placeholder="ex. Kaolack"
              value={structureZone}
              onChange={e => setStructureZone(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Modale préférences */}
      <Modal
        open={prefModal}
        onClose={() => setPrefModal(false)}
        title="Modifier les préférences générales"
        description="Ces valeurs s'appliquent à tout l'opérateur."
        footer={
          <>
            <Button variant="secondary" onClick={() => setPrefModal(false)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                setPrefSent(true);
                setTimeout(() => setPrefModal(false), 1200);
              }}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {prefSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Préférences enregistrées — audit tracé.
            </p>
          ) : null}
          <Select
            label="Devise"
            defaultValue="XOF"
            options={[
              { value: 'XOF', label: 'XOF — Franc CFA' },
              { value: 'XAF', label: 'XAF — Franc CFA' },
              { value: 'GNF', label: 'GNF — Franc guinéen' },
            ]}
          />
          <Select
            label="Fuseau horaire"
            defaultValue="UTC+0"
            options={[
              { value: 'UTC+0', label: 'UTC+0 (Dakar)' },
              { value: 'UTC+0', label: 'UTC+0 (Abidjan)' },
              { value: 'UTC+1', label: 'UTC+1' },
            ]}
          />
          <Input label="Seuil de double validation" prefix="FCFA" defaultValue="250 000" />
        </div>
      </Modal>

      {/* Modale règles métier */}
      <Modal
        open={regleModal}
        onClose={() => setRegleModal(false)}
        title="Modifier les règles métier"
        description="Plafonds, relances et escalade de recouvrement."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRegleModal(false)}>
              Annuler
            </Button>
            <Button
              onClick={() => {
                setRegleSent(true);
                setTimeout(() => setRegleModal(false), 1200);
              }}
            >
              Enregistrer
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {regleSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Règles métier enregistrées — audit tracé.
            </p>
          ) : null}
          <Input label="Plafond de caisse" prefix="FCFA" defaultValue="3 000 000" />
          <Select
            label="Relance impayé J+1"
            defaultValue="sms"
            options={[
              { value: 'sms', label: 'SMS automatique' },
              { value: 'sms_email', label: 'SMS + email' },
              { value: 'manuel', label: 'Manuelle' },
            ]}
          />
          <Input
            label="Escalade de recouvrement"
            defaultValue="J+1 SMS · J+3 appel · J+7 lettre"
          />
          <Select
            label="Double validation OTP"
            defaultValue="obligatoire"
            options={[
              { value: 'obligatoire', label: 'Obligatoire' },
              { value: 'au_dessus_du_seuil', label: 'Au-dessus du seuil uniquement' },
            ]}
          />
        </div>
      </Modal>
    </div>
  );
}
