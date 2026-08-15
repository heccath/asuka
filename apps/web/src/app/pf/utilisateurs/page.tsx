// Utilisateurs plateforme (Phase B — super admin) : comptes globaux de la
// plateforme (super admins, support). La création/modification/suppression de
// comptes — y compris la suppression d'un DG — arrive en Phase D. Données de
// démonstration.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Input, Modal, Select, StatCard, type Column } from '../../../components/ui';
import { DetailGrid, ViewAction } from '../../../components/ui/DetailGrid';

interface PfUserRow {
  id: string;
  nom: string;
  email: string;
  role: 'super_admin' | 'support';
  statut: 'actif' | 'suspendu';
  dernierAcces: string;
}

const DEMO_PF_USERS: PfUserRow[] = [
  { id: 'PU-1', nom: 'El Hadji Ndiaye', email: 'recit-pf@test.test', role: 'super_admin', statut: 'actif', dernierAcces: 'il y a 2 min' },
  { id: 'PU-2', nom: 'Sokhna Diallo', email: 'support@asuka.sn', role: 'support', statut: 'actif', dernierAcces: 'il y a 1 h' },
  { id: 'PU-3', nom: 'Ibrahima Sy', email: 'i.sy@asuka.sn', role: 'support', statut: 'suspendu', dernierAcces: 'il y a 8 j' },
];

const ROLE_META: Record<PfUserRow['role'], { label: string; tone: 'brand' | 'neutral' }> = {
  super_admin: { label: 'Super admin', tone: 'brand' },
  support: { label: 'Support', tone: 'neutral' },
};

export default function PfUtilisateursPage() {
  const [selected, setSelected] = useState<PfUserRow | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteNom, setInviteNom] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('support');
  const [inviteSent, setInviteSent] = useState(false);

  const columns: Column<PfUserRow>[] = [
    { key: 'nom', header: 'Utilisateur', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
    { key: 'email', header: 'Email', render: row => row.email },
    {
      key: 'role',
      header: 'Rôle',
      align: 'center',
      render: row => <Badge tone={ROLE_META[row.role].tone}>{ROLE_META[row.role].label}</Badge>,
    },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => <Badge tone={row.statut === 'actif' ? 'success' : 'danger'}>{row.statut === 'actif' ? 'Actif' : 'Suspendu'}</Badge>,
    },
    { key: 'dernierAcces', header: 'Dernier accès', align: 'right', render: row => row.dernierAcces },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row => <ViewAction label={`Voir ${row.nom}`} onClick={() => setSelected(row)} />,
    },
  ];

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-primary-700 text-xs font-semibold tracking-widest uppercase">
            Console plateforme
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Utilisateurs plateforme</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Comptes globaux : super admins et support. La gestion des utilisateurs de chaque opérateur
            arrive en Phase D (suppression incluse).
          </p>
        </div>
        <Button size="sm" onClick={() => setInviteOpen(true)}>
          Créer un compte plateforme
        </Button>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Super admins" value="1" tone="brand" />
        <StatCard label="Support" value="2" tone="neutral" />
        <StatCard label="Comptes actifs" value="2" tone="success" />
        <StatCard label="Comptes suspendus" value="1" tone="danger" />
      </div>

      <Card title="Comptes plateforme" subtitle="3 comptes de démonstration">
        <DataTable columns={columns} data={DEMO_PF_USERS} rowKey={r => r.id} />
      </Card>

      {/* Détail compte */}
      <Modal
        open={selected !== null}
        onClose={() => setSelected(null)}
        title={selected?.nom ?? 'Compte'}
        description={selected ? `${selected.email}` : undefined}
        footer={
          selected ? (
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {selected ? (
          <DetailGrid
            items={[
              ['Nom', selected.nom],
              ['Email', selected.email],
              ['Rôle', ROLE_META[selected.role].label],
              ['Statut', selected.statut === 'actif' ? 'Actif' : 'Suspendu'],
              ['Dernier accès', selected.dernierAcces],
              ['Créé le', '12/05/2026'],
            ]}
          />
        ) : null}
      </Modal>

      {/* Créer un compte plateforme */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Créer un compte plateforme"
        description="Super admin ou support — l'accès est global, sans tenant."
        footer={
          <>
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Annuler
            </Button>
            <Button
              disabled={!inviteNom.trim() || !inviteEmail.trim()}
              onClick={() => {
                setInviteSent(true);
                setTimeout(() => setInviteOpen(false), 1200);
              }}
            >
              Créer le compte
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Nom complet"
              placeholder="ex. Amina Sow"
              value={inviteNom}
              onChange={e => setInviteNom(e.target.value)}
              autoComplete="off"
            />
            <Input
              label="Email"
              type="email"
              placeholder="prenom.nom@asuka.sn"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              autoComplete="off"
            />
          </div>
          <Select
            label="Rôle"
            value={inviteRole}
            onChange={e => setInviteRole(e.target.value)}
            options={[
              { value: 'super_admin', label: 'Super admin' },
              { value: 'support', label: 'Support' },
            ]}
          />
          {inviteSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Compte plateforme créé pour {inviteEmail} — invitation envoyée.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
