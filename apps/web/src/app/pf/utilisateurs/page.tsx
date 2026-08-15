// Utilisateurs plateforme (Phase B — super admin) : comptes globaux de la
// plateforme (super admins, support). La création/modification/suppression de
// comptes — y compris la suppression d'un DG — arrive en Phase D. Données de
// démonstration.
'use client';

import { useState } from 'react';

import { Badge, Button, Card, DataTable, Input, Modal, Select, StatCard, type Column } from '../../../components/ui';
import { DetailGrid, IconAction, ViewAction } from '../../../components/ui/DetailGrid';

interface PfUserRow {
  id: string;
  nom: string;
  email: string;
  role: 'super_admin' | 'support';
  statut: 'actif' | 'suspendu';
  dernierAcces: string;
}

interface TenantUserRow {
  id: string;
  nom: string;
  email: string;
  tenant: string;
  role: string;
  statut: 'actif' | 'suspendu';
}

const DEMO_PF_USERS: PfUserRow[] = [
  { id: 'PU-1', nom: 'El Hadji Ndiaye', email: 'recit-pf@test.test', role: 'super_admin', statut: 'actif', dernierAcces: 'il y a 2 min' },
  { id: 'PU-2', nom: 'Sokhna Diallo', email: 'support@asuka.sn', role: 'support', statut: 'actif', dernierAcces: 'il y a 1 h' },
  { id: 'PU-3', nom: 'Ibrahima Sy', email: 'i.sy@asuka.sn', role: 'support', statut: 'suspendu', dernierAcces: 'il y a 8 j' },
];

const DEMO_TENANT_USERS: TenantUserRow[] = [
  { id: 'TU-1', nom: 'Mamadou Ndiaye', email: 'dg@soleil.imf', tenant: 'PILOT1', role: 'Directeur général', statut: 'actif' },
  { id: 'TU-2', nom: 'Awa Cissé', email: 'comptable@soleil.imf', tenant: 'PILOT1', role: 'Comptable', statut: 'actif' },
  { id: 'TU-3', nom: 'Oumar Sarr', email: 'caissier@soleil.imf', tenant: 'PILOT1', role: 'Caissier', statut: 'actif' },
  { id: 'TU-4', nom: 'Fatou Ba', email: 'agent@soleil.imf', tenant: 'PILOT1', role: 'Agent de crédit', statut: 'actif' },
  { id: 'TU-5', nom: 'Jean Dupont', email: 'dg@imf-dakar.sn', tenant: 'DEMO', role: 'Directeur général', statut: 'actif' },
  { id: 'TU-6', nom: 'Idrissa Kane', email: 'caissier@imf-dakar.sn', tenant: 'DEMO', role: 'Caissier', statut: 'suspendu' },
  { id: 'TU-7', nom: 'El Hadji Ndiaye', email: 'recit-pf@test.test', tenant: 'Plateforme', role: 'Super admin', statut: 'actif' },
];

const ROLE_META: Record<PfUserRow['role'], { label: string; tone: 'brand' | 'neutral' }> = {
  super_admin: { label: 'Super admin', tone: 'brand' },
  support: { label: 'Support', tone: 'neutral' },
};

const ROLE_LABEL: Record<string, string> = {
  dg: 'Directeur général',
  comptable: 'Comptable',
  caissier: 'Caissier',
  agent: 'Agent de crédit',
  recouvrement: 'Agent de recouvrement',
  super_admin: 'Super admin',
  support: 'Support',
};

/** Compte courant du super admin de démo — ne peut pas se supprimer (RG-3). */
const CURRENT_EMAIL = 'recit-pf@test.test';

export default function PfUtilisateursPage() {
  const [selected, setSelected] = useState<PfUserRow | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteNom, setInviteNom] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('support');
  const [inviteSent, setInviteSent] = useState(false);

  // Suppression (D2/D3) — motif obligatoire, double confirmation pour un DG,
  // interdiction de se supprimer soi-même (RG-2/RG-3).
  const [tenantUsers, setTenantUsers] = useState<TenantUserRow[]>(DEMO_TENANT_USERS);
  const [tenantFilter, setTenantFilter] = useState('tous');
  const [toDelete, setToDelete] = useState<TenantUserRow | null>(null);
  const [motif, setMotif] = useState('');
  const [confirmDg, setConfirmDg] = useState(false);
  const [deleteSent, setDeleteSent] = useState(false);

  const isDg = toDelete ? toDelete.role === 'Directeur général' : false;
  const isSelf = toDelete ? toDelete.email === CURRENT_EMAIL : false;
  const canDelete = toDelete !== null && !isSelf && motif.trim().length > 0 && (!isDg || confirmDg);

  const openDelete = (row: TenantUserRow) => {
    setToDelete(row);
    setMotif('');
    setConfirmDg(false);
    setDeleteSent(false);
  };

  const confirmDelete = () => {
    if (!toDelete || !canDelete) return;
    setTenantUsers(prev => prev.filter(u => u.id !== toDelete.id));
    setDeleteSent(true);
    setTimeout(() => setToDelete(null), 1400);
  };

  const filteredTenantUsers =
    tenantFilter === 'tous' ? tenantUsers : tenantUsers.filter(u => u.tenant === tenantFilter);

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
            Comptes globaux (super admins, support) et gestion des utilisateurs de tous les
            opérateurs — y compris la suppression d&apos;un directeur.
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

      {/* Utilisateurs des opérateurs — filtre + suppression (D2/D3) */}
      <Card
        title="Utilisateurs des opérateurs"
        subtitle="Tous les comptes de la plateforme, tous tenants"
        actions={
          <Select
            value={tenantFilter}
            onChange={e => setTenantFilter(e.target.value)}
            options={[
              { value: 'tous', label: 'Tous les opérateurs' },
              { value: 'PILOT1', label: 'PILOT1 · IMF Soleil' },
              { value: 'DEMO', label: 'DEMO · IMF Dakar' },
              { value: 'Plateforme', label: 'Plateforme' },
            ]}
          />
        }
      >
        <DataTable
          columns={[
            { key: 'nom', header: 'Utilisateur', sortable: true, render: row => <span className="font-medium">{row.nom}</span> },
            { key: 'email', header: 'Email', render: row => row.email },
            { key: 'tenant', header: 'Opérateur', sortable: true, render: row => row.tenant },
            { key: 'role', header: 'Rôle', render: row => ROLE_LABEL[row.role] ?? row.role },
            {
              key: 'statut',
              header: 'Statut',
              align: 'center',
              render: row => <Badge tone={row.statut === 'actif' ? 'success' : 'danger'}>{row.statut === 'actif' ? 'Actif' : 'Suspendu'}</Badge>,
            },
            {
              key: 'actions',
              header: '',
              align: 'right',
              render: row =>
                row.email === CURRENT_EMAIL ? null : (
                  <IconAction label={`Supprimer ${row.nom}`} onClick={() => openDelete(row)}>
                    <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
                      <path
                        fillRule="evenodd"
                        d="M7.5 3.75A1.5 1.5 0 0 1 9 2.25h2a1.5 1.5 0 0 1 1.5 1.5v.75H16a.75.75 0 0 1 0 1.5h-.75l-.72 10.1a2.25 2.25 0 0 1-2.25 2.15h-6.56a2.25 2.25 0 0 1-2.25-2.15l-.72-10.1H4a.75.75 0 0 1 0-1.5h3.5v-.75ZM9.75 6.75a.75.75 0 0 1 .75.75v6a.75.75 0 0 1-1.5 0v-6a.75.75 0 0 1 .75-.75Zm2.25.75v6a.75.75 0 0 0 1.5 0v-6a.75.75 0 0 0-1.5 0Z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </IconAction>
                ),
            },
          ]}
          data={filteredTenantUsers}
          rowKey={r => r.id}
        />
      </Card>

      {/* Suppression d'un utilisateur (RG-2/RG-3) */}
      <Modal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={toDelete ? `Supprimer ${toDelete.nom}` : 'Supprimer'}
        description={
          toDelete
            ? `${toDelete.email} · ${toDelete.tenant} — action irréversible et tracée (audit).`
            : undefined
        }
        footer={
          toDelete ? (
            <>
              <Button variant="secondary" onClick={() => setToDelete(null)}>
                Annuler
              </Button>
              <Button variant="danger" disabled={!canDelete} onClick={confirmDelete}>
                Supprimer définitivement
              </Button>
            </>
          ) : null
        }
      >
        {toDelete ? (
          <div className="space-y-4">
            {deleteSent ? (
              <p role="status" className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium">
                Compte supprimé — session révoquée et audit tracé.
              </p>
            ) : null}
            {isSelf ? (
              <p role="alert" className="bg-warning-bg text-warning rounded-xl px-3 py-2 text-sm font-medium">
                Vous ne pouvez pas supprimer votre propre compte (RG-3).
              </p>
            ) : null}
            <DetailGrid
              items={[
                ['Utilisateur', toDelete.nom],
                ['Email', toDelete.email],
                ['Opérateur', toDelete.tenant],
                ['Rôle', ROLE_LABEL[toDelete.role] ?? toDelete.role],
              ]}
            />
            <Input
              label="Motif de suppression (obligatoire)"
              placeholder="ex. Départ de l'organisation, doublon de compte…"
              value={motif}
              onChange={e => setMotif(e.target.value)}
            />
            {isDg ? (
              <label className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning-bg p-3 text-sm">
                <input
                  type="checkbox"
                  checked={confirmDg}
                  onChange={e => setConfirmDg(e.target.checked)}
                  className="accent-warning mt-0.5 size-4"
                />
                <span className="text-slate-700">
                  Il s&apos;agit d&apos;un <strong>directeur général</strong>. Je confirme la suppression
                  définitive de ce compte (double confirmation requise).
                </span>
              </label>
            ) : null}
          </div>
        ) : null}
      </Modal>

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
