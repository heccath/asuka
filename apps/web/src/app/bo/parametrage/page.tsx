// Paramètres (SC-BO-paramétrage) : produits de crédit, structures et
// préférences de l'opérateur. Données de démonstration en socle.
'use client';

import { Badge, Card, DataTable, type Column } from '../../../components/ui';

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

const DEMO_PRODUITS: ProduitRow[] = [
  { id: 'PRD-1', code: 'MCI-01', nom: 'Crédit commerce', taux: '24 % dégressif', duree: '1 à 12 mois', statut: 'actif' },
  { id: 'PRD-2', code: 'MCI-02', nom: 'Micro-entreprise', taux: '22 % dégressif', duree: '1 à 18 mois', statut: 'actif' },
  { id: 'PRD-3', code: 'GRP-01', nom: 'Crédit groupe', taux: '20 % dégressif', duree: '1 à 12 mois', statut: 'actif' },
  { id: 'PRD-4', code: 'EPG-01', nom: 'Épargne garantie', taux: '—', duree: '6 à 24 mois', statut: 'inactif' },
];

const produitColumns: Column<ProduitRow>[] = [
  { key: 'code', header: 'Code', render: row => <span className="tabular text-xs">{row.code}</span> },
  { key: 'nom', header: 'Produit', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
  { key: 'taux', header: 'Taux', render: row => row.taux },
  { key: 'duree', header: 'Durée', render: row => row.duree },
  {
    key: 'statut',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={row.statut === 'actif' ? 'success' : 'neutral'}>{row.statut === 'actif' ? 'Actif' : 'Inactif'}</Badge>,
  },
];

const DEMO_STRUCTURES: StructureRow[] = [
  { id: 'ST-1', nom: 'Siège — Dakar Plateau', type: 'Siège', zone: 'Dakar', equipe: 14 },
  { id: 'ST-2', nom: 'Agence Dakar — Médina', type: 'Agence', zone: 'Dakar', equipe: 12 },
  { id: 'ST-3', nom: 'Agence Pikine', type: 'Agence', zone: 'Pikine', equipe: 9 },
  { id: 'ST-4', nom: 'Agence Thiès', type: 'Agence', zone: 'Thiès', equipe: 7 },
];

const structureColumns: Column<StructureRow>[] = [
  { key: 'nom', header: 'Structure', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
  { key: 'type', header: 'Type', render: row => row.type },
  { key: 'zone', header: 'Zone', render: row => row.zone },
  { key: 'equipe', header: 'Équipe', align: 'center', render: row => row.equipe + ' pers.' },
];

export default function ParametragePage() {
  return (
    <div className="space-y-6">
      <section>
        <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
          Back-office · IMF Dakar
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Paramètres</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Configuration de l&apos;opérateur — produits, structures et préférences.
        </p>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Produits de crédit"
          subtitle="Paramètres et frais par produit"
          actions={<Badge tone="brand">4 produits</Badge>}
        >
          <DataTable columns={produitColumns} data={DEMO_PRODUITS} rowKey={r => r.id} />
        </Card>

        <Card
          title="Structures"
          subtitle="Siège et agences de l'opérateur"
          actions={<Badge tone="brand">4 structures</Badge>}
        >
          <DataTable columns={structureColumns} data={DEMO_STRUCTURES} rowKey={r => r.id} />
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Préférences générales">
          <dl className="space-y-3 text-sm">
            {[
              ['Devise', 'FCFA (XOF)'],
              ['Pays', 'Sénégal'],
              ['Fuseau horaire', 'UTC+0 (Dakar)'],
              ['Format de date', 'JJ/MM/AAAA'],
              ['Seuil double validation', '250 000 FCFA'],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-medium text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card title="Règles métier">
          <dl className="space-y-3 text-sm">
            {[
              ['Plafond de caisse', '3 000 000 FCFA'],
              ['Relance impayé J+1', 'SMS automatique'],
              ['Escalade recouvrement', 'J+1 SMS · J+3 appel · J+7 lettre'],
              ['Grille 5 C', 'Actif (évaluation indicative)'],
              ['Double validation OTP', 'Obligatoire'],
            ].map(([k, v]) => (
              <div key={k} className="flex items-center justify-between border-b border-slate-100 pb-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="font-medium text-slate-800">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </div>
  );
}
