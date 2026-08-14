// Utilisateurs (SC-BO-accès — Sprint) : membres de l'équipe, rôles, structures
// et statut des comptes. Données de démonstration en socle.
'use client';

import { useState } from 'react';

import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';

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
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteNom, setInviteNom] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('agent');
  const [inviteSent, setInviteSent] = useState(false);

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
        <div className="flex items-center gap-2">
          <a
            href="/pf"
            className="text-violet-600 inline-flex h-8 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold shadow-sm transition-colors hover:bg-slate-50"
          >
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path d="M2.75 4.5A1.75 1.75 0 0 1 4.5 2.75h11a1.75 1.75 0 0 1 1.75 1.75v6a1.75 1.75 0 0 1-1.75 1.75h-7.25a1 1 0 0 0-.7.3l-2.05 2.04a1 1 0 0 1-1.7-.7V13h-.3A1.75 1.75 0 0 1 2.75 11.25v-6.75Z" />
            </svg>
            Console plateforme
          </a>
          <Button size="sm" onClick={() => setInviteOpen(true)}>
            Inviter un utilisateur
          </Button>
        </div>
      </section>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="text-sm text-slate-600">
          <span className="font-semibold text-slate-800">Super admin plateforme</span> : rôle
          global (sans tenant) qui configure la plateforme et crée tous les opérateurs et leurs
          utilisateurs initiaux — géré depuis la{' '}
          <a href="/pf" className="font-semibold text-violet-600 hover:underline">
            Console plateforme
          </a>
          . Ici, vous gérez uniquement l&apos;équipe de votre opérateur (RBAC par rôle).
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Utilisateurs actifs" value="42" delta={{ value: '+3', direction: 'up', positive: true }} hint="ce mois" tone="brand" />
        <StatCard label="Agents de terrain" value="18" hint="dont 2 en congé" tone="neutral" />
        <StatCard label="Caissiers" value="9" hint="sur 3 structures" tone="neutral" />
        <StatCard label="Invitations en attente" value="2" hint="à relancer" tone="warning" />
      </div>

      <Card title="Membres de l'équipe" subtitle="6 comptes de démonstration">
        <DataTable columns={columns} data={DEMO_USERS} rowKey={r => r.id} />
      </Card>

      {/* Inviter un utilisateur */}
      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Inviter un utilisateur"
        description="L&apos;invitation est envoyée par email — l&apos;accès est activé à la première connexion."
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
              Envoyer l&apos;invitation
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
              placeholder="prenom.nom@imf.sn"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Rôle"
              value={inviteRole}
              onChange={e => setInviteRole(e.target.value)}
              options={[
                { value: 'agent', label: 'Agent de crédit' },
                { value: 'caissier', label: 'Caissier' },
                { value: 'comptable', label: 'Comptable' },
                { value: 'recouvrement', label: 'Agent de recouvrement' },
                { value: 'dg', label: 'Directeur général' },
              ]}
            />
            <Select
              label="Structure"
              defaultValue="agence-dakar"
              options={[
                { value: 'siege', label: 'Siège — Dakar Plateau' },
                { value: 'agence-dakar', label: 'Agence Dakar — Médina' },
                { value: 'agence-pikine', label: 'Agence Pikine' },
                { value: 'agence-thies', label: 'Agence Thiès' },
              ]}
            />
          </div>
          {inviteSent ? (
            <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
              Invitation envoyée à {inviteEmail} — elle expirera dans 7 jours.
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
