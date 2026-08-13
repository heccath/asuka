// Utilisateurs (SC-BO-accès — Sprint) : membres de l'équipe, rôles, structures
// et statut des comptes. Données de démonstration en socle.
'use client';

import { Badge, Button, Card, DataTable, StatCard, type Column } from '../../../components/ui';

interface UserRow {
  id: string;
  nom: string;
  email: string;
  role: string;
  structure: string;
  statut: 'actif' | 'invite' | 'suspendu';
}

const DEMO_USERS: UserRow[] = [
  { id: 'US-501', nom: 'Mamadou Ndiaye', email: 'm.ndiaye@imf-dakar.sn', role: 'Directeur général', structure: 'Siège — Dakar Plateau', statut: 'actif' },
  { id: 'US-502', nom: 'Awa Cissé', email: 'a.cisse@imf-dakar.sn', role: 'Comptable', structure: 'Siège — Dakar Plateau', statut: 'actif' },
  { id: 'US-503', nom: 'Oumar Sarr', email: 'o.sarr@imf-dakar.sn', role: 'Caissier', structure: 'Agence Dakar — Médina', statut: 'actif' },
  { id: 'US-504', nom: 'Fatou Ba', email: 'f.ba@imf-dakar.sn', role: 'Agent de crédit', structure: 'Agence Dakar — Médina', statut: 'actif' },
  { id: 'US-505', nom: 'Ibrahima Fall', email: 'i.fall@imf-dakar.sn', role: 'Agent de recouvrement', structure: 'Agence Thiès', statut: 'invite' },
  { id: 'US-506', nom: 'Ndèye Sy', email: 'n.sy@imf-dakar.sn', role: 'Caissier', structure: 'Agence Pikine', statut: 'suspendu' },
];

const STATUS_META: Record<UserRow['statut'], { label: string; tone: 'success' | 'info' | 'danger' }> = {
  actif: { label: 'Actif', tone: 'success' },
  invite: { label: 'Invité', tone: 'info' },
  suspendu: { label: 'Suspendu', tone: 'danger' },
};

const columns: Column<UserRow>[] = [
  { key: 'nom', header: 'Utilisateur', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
  { key: 'email', header: 'Email', render: row => row.email },
  { key: 'role', header: 'Rôle', sortable: true, render: row => row.role },
  { key: 'structure', header: 'Structure', render: row => row.structure },
  {
    key: 'statut',
    header: 'Statut',
    align: 'center',
    render: row => <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>,
  },
];

export default function UtilisateursPage() {
  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
            Back-office · IMF Dakar
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Utilisateurs</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Équipe, rôles et accès — les permissions sont gérées par le serveur (RBAC).
          </p>
        </div>
        <Button size="sm">Inviter un utilisateur</Button>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Utilisateurs actifs" value="42" delta={{ value: '+3', direction: 'up', positive: true }} hint="ce mois" tone="brand" />
        <StatCard label="Agents de terrain" value="18" hint="dont 2 en congé" tone="neutral" />
        <StatCard label="Caissiers" value="9" hint="sur 3 structures" tone="neutral" />
        <StatCard label="Invitations en attente" value="2" hint="à relancer" tone="warning" />
      </div>

      <Card title="Membres de l'équipe" subtitle="6 comptes de démonstration">
        <DataTable columns={columns} data={DEMO_USERS} rowKey={r => r.id} />
      </Card>
    </div>
  );
}
