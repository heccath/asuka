// Utilisateurs plateforme (Phases B + E3 — super admin) : comptes globaux de la
// plateforme et gestion de TOUS les utilisateurs (tous tenants). Branché sur
// l'API réelle /api/v1/platform/users (migration 0019) hors mode démo :
//   - liste complète (RLS contournée par fonction SECURITY DEFINER) ;
//   - création d'un compte plateforme (super_admin | support) ;
//   - désactivation définitive avec motif obligatoire, double confirmation pour
//     un DG, interdiction de se désactiver soi-même (RG-2/RG-3).
'use client';

import { useEffect, useState } from 'react';

import { useSession } from '../../../components/auth/AuthGate';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Input,
  Modal,
  PageHeader,
  Select,
  StatCard,
  type Column,
} from '../../../components/ui';
import { DetailGrid, RowAction } from '../../../components/ui/DetailGrid';
import { ApiError } from '../../../lib/api';
import { startImpersonation } from '../../../lib/auth';
import {
  createPlatformUserApi,
  disablePlatformUserApi,
  fetchPlatformUsers,
  type ApiPlatformUser,
} from '../../../lib/platform-users';

interface PfAccountRow {
  id: string;
  nom: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  role: 'super_admin' | 'support';
  statut: 'actif' | 'suspendu';
  dernierAcces: string;
}

interface TenantUserRow {
  id: string;
  nom: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  tenant: string;
  role: string;
  statut: 'actif' | 'suspendu';
  estDg: boolean;
}

const DEMO_PF_ACCOUNTS: PfAccountRow[] = [
  {
    id: 'PU-1',
    nom: 'El Hadji Ndiaye',
    email: 'recit-pf@test.test',
    firstName: 'El Hadji',
    lastName: 'Ndiaye',
    role: 'super_admin',
    statut: 'actif',
    dernierAcces: 'il y a 2 min',
  },
  {
    id: 'PU-2',
    nom: 'Sokhna Diallo',
    email: 'support@asuka.sn',
    firstName: 'Sokhna',
    lastName: 'Diallo',
    role: 'support',
    statut: 'actif',
    dernierAcces: 'il y a 1 h',
  },
  {
    id: 'PU-3',
    nom: 'Ibrahima Sy',
    email: 'i.sy@asuka.sn',
    firstName: 'Ibrahima',
    lastName: 'Sy',
    role: 'support',
    statut: 'suspendu',
    dernierAcces: 'il y a 8 j',
  },
];

const DEMO_TENANT_USERS: TenantUserRow[] = [
  {
    id: 'TU-1',
    nom: 'Mamadou Ndiaye',
    email: 'dg@soleil.imf',
    firstName: 'Mamadou',
    lastName: 'Ndiaye',
    tenant: 'PILOT1',
    role: 'Directeur général',
    statut: 'actif',
    estDg: true,
  },
  {
    id: 'TU-2',
    nom: 'Awa Cissé',
    email: 'comptable@soleil.imf',
    firstName: 'Awa',
    lastName: 'Cissé',
    tenant: 'PILOT1',
    role: 'Comptable',
    statut: 'actif',
    estDg: false,
  },
  {
    id: 'TU-3',
    nom: 'Oumar Sarr',
    email: 'caissier@soleil.imf',
    firstName: 'Oumar',
    lastName: 'Sarr',
    tenant: 'PILOT1',
    role: 'Caissier',
    statut: 'actif',
    estDg: false,
  },
  {
    id: 'TU-4',
    nom: 'Fatou Ba',
    email: 'agent@soleil.imf',
    firstName: 'Fatou',
    lastName: 'Ba',
    tenant: 'PILOT1',
    role: 'Agent de crédit',
    statut: 'actif',
    estDg: false,
  },
  {
    id: 'TU-5',
    nom: 'Jean Dupont',
    email: 'dg@imf-dakar.sn',
    firstName: 'Jean',
    lastName: 'Dupont',
    tenant: 'DEMO',
    role: 'Directeur général',
    statut: 'actif',
    estDg: true,
  },
  {
    id: 'TU-6',
    nom: 'Idrissa Kane',
    email: 'caissier@imf-dakar.sn',
    firstName: 'Idrissa',
    lastName: 'Kane',
    tenant: 'DEMO',
    role: 'Caissier',
    statut: 'suspendu',
    estDg: false,
  },
  {
    id: 'TU-7',
    nom: 'El Hadji Ndiaye',
    email: 'recit-pf@test.test',
    firstName: 'El Hadji',
    lastName: 'Ndiaye',
    tenant: 'Plateforme',
    role: 'Super admin',
    statut: 'actif',
    estDg: false,
  },
];

const ROLE_META: Record<PfAccountRow['role'], { label: string; tone: 'brand' | 'neutral' }> = {
  super_admin: { label: 'Super admin', tone: 'brand' },
  support: { label: 'Support', tone: 'neutral' },
};

const ROLE_LABEL: Record<string, string> = {
  dg: 'Directeur général',
  comptable: 'Comptable',
  caissier: 'Caissier',
  agent: 'Agent de crédit',
  recouvrement: 'Agent de recouvrement',
  comite: 'Comité de crédit',
  risques: 'Risques & conformité',
  super_admin: 'Super admin',
  support: 'Support',
};

/** Compte courant du super admin de démo — ne peut pas se désactiver (RG-3). */
const DEMO_CURRENT_EMAIL = 'recit-pf@test.test';

export default function PfUtilisateursPage() {
  const { user: sessionUser, isDemo } = useSession();
  const currentEmail = isDemo ? DEMO_CURRENT_EMAIL : (sessionUser?.email ?? '');

  // Comptes plateforme (démo) + utilisateurs des opérateurs (démo, mutable).
  const [pfAccounts, setPfAccounts] = useState<PfAccountRow[]>(isDemo ? DEMO_PF_ACCOUNTS : []);
  const [tenantUsers, setTenantUsers] = useState<TenantUserRow[]>(isDemo ? DEMO_TENANT_USERS : []);
  // Branchement API (hors démo).
  const [liveUsers, setLiveUsers] = useState<ApiPlatformUser[] | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [selected, setSelected] = useState<PfAccountRow | null>(null);
  const [selectedTenant, setSelectedTenant] = useState<TenantUserRow | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteFirstName, setInviteFirstName] = useState('');
  const [inviteLastName, setInviteLastName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteRole, setInviteRole] = useState('support');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Désactivation (D3/RG-2/RG-3) — motif obligatoire, double confirmation DG.
  const [tenantFilter, setTenantFilter] = useState('tous');
  const [toDelete, setToDelete] = useState<TenantUserRow | null>(null);
  const [motif, setMotif] = useState('');
  const [confirmDg, setConfirmDg] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteSent, setDeleteSent] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Impersonation (migration 0036) — se connecter « en tant que ».
  const [toImpersonate, setToImpersonate] = useState<TenantUserRow | null>(null);
  const [impMotif, setImpMotif] = useState('');
  const [impBusy, setImpBusy] = useState(false);
  const [impError, setImpError] = useState<string | null>(null);

  const loadLive = async () => {
    try {
      setLiveUsers(await fetchPlatformUsers());
      setLiveError(null);
    } catch (err) {
      setLiveError(
        err instanceof ApiError ? err.message : 'Impossible de charger les utilisateurs.'
      );
    }
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      await loadLive();
    })();
  }, [isDemo]);

  // Lignes affichées : API en mode réel, démo sinon.
  const livePfAccounts: PfAccountRow[] = (liveUsers ?? [])
    .filter(u => u.level === 'plateforme')
    .map(u => {
      const fName = u.firstName ?? '';
      const lName = u.lastName ?? '';
      return {
        id: u.id,
        nom: [fName, lName].filter(Boolean).join(' ') || u.email.split('@')[0],
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.roleCodes.includes('super_admin') ? 'super_admin' : 'support',
        statut: u.status === 'actif' ? 'actif' : 'suspendu',
        dernierAcces: '—',
      };
    });
  const liveTenantUsers: TenantUserRow[] = (liveUsers ?? [])
    .filter(u => u.level !== 'plateforme')
    .map(u => {
      const fName = u.firstName ?? '';
      const lName = u.lastName ?? '';
      return {
        id: u.id,
        nom: [fName, lName].filter(Boolean).join(' ') || u.email.split('@')[0],
        email: u.email,
        firstName: u.firstName,
        lastName: u.lastName,
        tenant: u.tenantCode ?? 'Plateforme',
        role: u.roleCodes.length > 0 ? (ROLE_LABEL[u.roleCodes[0]] ?? u.roleCodes[0]) : '—',
        statut: u.status === 'actif' ? 'actif' : 'suspendu',
        estDg: u.roleCodes.includes('dg'),
      };
    });

  const shownPfAccounts = liveUsers ? livePfAccounts : pfAccounts;
  const shownTenantUsers = liveUsers ? liveTenantUsers : tenantUsers;

  const tenantOptions = Array.from(new Set(shownTenantUsers.map(u => u.tenant)));
  const filteredTenantUsers =
    tenantFilter === 'tous'
      ? shownTenantUsers
      : shownTenantUsers.filter(u => u.tenant === tenantFilter);

  const isDg = toDelete ? toDelete.estDg : false;
  const isSelf = toDelete ? toDelete.email === currentEmail : false;
  const canDelete = toDelete !== null && !isSelf && motif.trim().length > 0 && (!isDg || confirmDg);

  const openDelete = (row: TenantUserRow) => {
    setToDelete(row);
    setMotif('');
    setConfirmDg(false);
    setDeleteSent(false);
    setDeleteError(null);
  };

  const confirmDelete = async () => {
    if (!toDelete || !canDelete) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      if (isDemo) {
        setTenantUsers(prev => prev.filter(u => u.id !== toDelete.id));
      } else {
        await disablePlatformUserApi(toDelete.id, motif);
        await loadLive();
      }
      setDeleteSent(true);
      setTimeout(() => setToDelete(null), 1400);
    } catch (err) {
      setDeleteError(
        err instanceof ApiError ? err.message : 'Désactivation impossible — réessayez.'
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmImpersonate = async () => {
    if (!toImpersonate) return;
    if (!impMotif.trim()) {
      setImpError("Le motif est obligatoire pour ouvrir une session d'impersonation.");
      return;
    }
    if (impBusy) return;
    setImpBusy(true);
    setImpError(null);
    try {
      const result = await startImpersonation(toImpersonate.id, impMotif.trim());
      const dest = result.user.level === 'plateforme' ? '/pf' : '/bo';
      window.location.href = dest;
    } catch (err) {
      setImpError(
        err instanceof ApiError ? err.message : "Impossible d'ouvrir la session d'impersonation."
      );
    } finally {
      setImpBusy(false);
    }
  };

  const createAccount = async () => {
    setInviteBusy(true);
    setInviteError(null);
    try {
      const fName = inviteFirstName.trim();
      const lName = inviteLastName.trim();
      if (isDemo) {
        setPfAccounts(prev => [
          ...prev,
          {
            id: `PU-${prev.length + 1}`,
            nom: [fName, lName].filter(Boolean).join(' ') || inviteEmail.split('@')[0],
            email: inviteEmail,
            firstName: fName ?? null,
            lastName: lName ?? null,
            role: inviteRole as 'super_admin' | 'support',
            statut: 'actif',
            dernierAcces: '—',
          },
        ]);
      } else {
        await createPlatformUserApi({
          email: inviteEmail,
          firstName: inviteFirstName.trim(),
          lastName: inviteLastName.trim(),
          password: invitePassword.length > 0 ? invitePassword : undefined,
          roleCode: inviteRole,
        });
        await loadLive();
      }
      setInviteSent(true);
      setTimeout(() => setInviteOpen(false), 1400);
    } catch (err) {
      setInviteError(err instanceof ApiError ? err.message : 'Création impossible — réessayez.');
    } finally {
      setInviteBusy(false);
    }
  };

  const pfColumns: Column<PfAccountRow>[] = [
    {
      key: 'lastName',
      header: 'Nom',
      sortable: true,
      render: row => <span className="font-medium">{row.lastName || '—'}</span>,
    },
    { key: 'firstName', header: 'Prénom', sortable: true, render: row => row.firstName || '—' },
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
      render: row => (
        <Badge tone={row.statut === 'actif' ? 'success' : 'danger'}>
          {row.statut === 'actif' ? 'Actif' : 'Désactivé'}
        </Badge>
      ),
    },
    {
      key: 'dernierAcces',
      header: 'Dernier accès',
      align: 'right',
      render: row => row.dernierAcces,
    },
    {
      key: 'impersonate',
      header: '',
      align: 'right',
      render: row =>
        row.email === currentEmail ? null : (
          <RowAction
            label="Se connecter"
            onClick={() => {
              setToImpersonate({
                ...row,
                tenant: 'Plateforme',
                role: ROLE_META[row.role].label,
                statut: row.statut,
                estDg: false,
              });
              setImpMotif('');
              setImpError(null);
            }}
          >
            <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
              <path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-4.5 7a4.5 4.5 0 0 1 9 0 .75.75 0 0 1-.75.75h-7.5A.75.75 0 0 1 2.5 15Zm10.5-1.25a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75-2.5h2.25a.75.75 0 0 0 0-1.5h-2.25a.75.75 0 0 0 0 1.5Z" />
            </svg>
          </RowAction>
        ),
    },
  ];

  const tenantColumns: Column<TenantUserRow>[] = [
    {
      key: 'lastName',
      header: 'Nom',
      sortable: true,
      render: row => <span className="font-medium">{row.lastName || '—'}</span>,
    },
    { key: 'firstName', header: 'Prénom', sortable: true, render: row => row.firstName || '—' },
    { key: 'email', header: 'Email', render: row => row.email },
    { key: 'tenant', header: 'Opérateur', sortable: true, render: row => row.tenant },
    { key: 'role', header: 'Rôle', render: row => row.role },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={row.statut === 'actif' ? 'success' : 'danger'}>
          {row.statut === 'actif' ? 'Actif' : 'Désactivé'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row =>
        row.email === currentEmail ? null : (
          <div className="flex items-center justify-end gap-1.5">
            <RowAction
              label="Se connecter"
              onClick={() => {
                setToImpersonate(row);
                setImpMotif('');
                setImpError(null);
              }}
            >
              <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
                <path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-4.5 7a4.5 4.5 0 0 1 9 0 .75.75 0 0 1-.75.75h-7.5A.75.75 0 0 1 2.5 15Zm10.5-1.25a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75-2.5h2.25a.75.75 0 0 0 0-1.5h-2.25a.75.75 0 0 0 0 1.5Z" />
              </svg>
            </RowAction>
            <RowAction label="Désactiver" tone="danger" onClick={() => openDelete(row)}>
              <svg aria-hidden className="size-3.5" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M7.5 3.75A1.5 1.5 0 0 1 9 2.25h2a1.5 1.5 0 0 1 1.5 1.5v.75H16a.75.75 0 0 1 0 1.5h-.75l-.72 10.1a2.25 2.25 0 0 1-2.25 2.15h-6.56a2.25 2.25 0 0 1-2.25-2.15l-.72-10.1H4a.75.75 0 0 1 0-1.5h3.5v-.75ZM9.75 6.75a.75.75 0 0 1 .75.75v6a.75.75 0 0 1-1.5 0v-6a.75.75 0 0 1 .75-.75Zm2.25.75v6a.75.75 0 0 0 1.5 0v-6a.75.75 0 0 0-1.5 0Z"
                  clipRule="evenodd"
                />
              </svg>
            </RowAction>
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Console plateforme"
        title="Utilisateurs plateforme"
        description={
          <>
            Comptes globaux (super admins, support) et gestion des utilisateurs de tous les
            opérateurs — désactivation d&apos;un directeur incluse.{' '}
            {liveUsers
              ? 'Synchronisé avec l’API.'
              : isDemo
                ? 'Mode démo : données fictives.'
                : 'Chargement…'}
          </>
        }
        actions={
          <Button size="sm" onClick={() => setInviteOpen(true)}>
            Créer un compte plateforme
          </Button>
        }
      />

      {liveError ? (
        <p
          role="alert"
          className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
        >
          {liveError}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Super admins"
          value={String(shownPfAccounts.filter(u => u.role === 'super_admin').length)}
          tone="brand"
        />
        <StatCard
          label="Support"
          value={String(shownPfAccounts.filter(u => u.role === 'support').length)}
          tone="neutral"
        />
        <StatCard
          label="Comptes actifs"
          value={String(shownTenantUsers.filter(u => u.statut === 'actif').length)}
          tone="success"
        />
        <StatCard
          label="Comptes désactivés"
          value={String(shownTenantUsers.filter(u => u.statut === 'suspendu').length)}
          tone="danger"
        />
      </div>

      <Card title="Comptes plateforme" subtitle="Super admins et support — sans tenant">
        <DataTable
          columns={pfColumns}
          data={shownPfAccounts}
          rowKey={r => r.id}
          onRowClick={row => setSelected(row)}
        />
      </Card>

      <Card
        title="Utilisateurs des opérateurs"
        subtitle="Tous les comptes de la plateforme, tous tenants"
        actions={
          <Select
            value={tenantFilter}
            onChange={e => setTenantFilter(e.target.value)}
            options={[
              { value: 'tous', label: 'Tous les opérateurs' },
              ...tenantOptions.map(t => ({ value: t, label: t })),
            ]}
          />
        }
      >
        <DataTable
          columns={tenantColumns}
          data={filteredTenantUsers}
          rowKey={r => r.id}
          onRowClick={row => setSelectedTenant(row)}
        />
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
              ['Nom', selected.lastName || '—'],
              ['Prénom', selected.firstName || '—'],
              ['Email', selected.email],
              ['Rôle', ROLE_META[selected.role].label],
              ['Statut', selected.statut === 'actif' ? 'Actif' : 'Désactivé'],
              ['Dernier accès', selected.dernierAcces],
            ]}
          />
        ) : null}
      </Modal>

      {/* Détail utilisateur opérateur */}
      <Modal
        open={selectedTenant !== null}
        onClose={() => setSelectedTenant(null)}
        title={
          selectedTenant
            ? `${selectedTenant.lastName || ''} ${selectedTenant.firstName || ''}`.trim() ||
              selectedTenant.email
            : 'Utilisateur'
        }
        description={
          selectedTenant ? `${selectedTenant.email} · ${selectedTenant.tenant}` : undefined
        }
        footer={
          selectedTenant ? (
            <Button variant="secondary" onClick={() => setSelectedTenant(null)}>
              Fermer
            </Button>
          ) : null
        }
      >
        {selectedTenant ? (
          <DetailGrid
            items={[
              ['Nom', selectedTenant.lastName || '—'],
              ['Prénom', selectedTenant.firstName || '—'],
              ['Email', selectedTenant.email],
              ['Opérateur', selectedTenant.tenant],
              ['Rôle', selectedTenant.role],
              ['Statut', selectedTenant.statut === 'actif' ? 'Actif' : 'Désactivé'],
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
              disabled={
                !inviteLastName.trim() ||
                !inviteFirstName.trim() ||
                !inviteEmail.trim() ||
                inviteBusy
              }
              isLoading={inviteBusy}
              onClick={() => void createAccount()}
            >
              {invitePassword.length > 0 ? 'Créer le compte' : "Envoyer l'invitation"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {inviteError ? (
            <p
              role="alert"
              className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
            >
              {inviteError}
            </p>
          ) : null}
          {inviteSent ? (
            <p
              role="status"
              className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
            >
              Compte plateforme créé pour {inviteEmail} —{' '}
              {isDemo ? 'invitation envoyée.' : 'actif immédiatement.'}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Nom (famille)"
              placeholder="ex. Ndiaye"
              value={inviteLastName}
              onChange={e => setInviteLastName(e.target.value)}
              autoComplete="family-name"
            />
            <Input
              label="Prénom(s)"
              placeholder="ex. Amina"
              value={inviteFirstName}
              onChange={e => setInviteFirstName(e.target.value)}
              autoComplete="given-name"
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
          <p className="-mt-2 text-xs text-slate-400">
            Si le nom complet est rempli, les champs Nom/Prénom sont pré-remplis automatiquement.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {!isDemo ? (
              <Input
                label="Mot de passe (optionnel)"
                type="password"
                placeholder="Laissez vide pour envoyer une invitation"
                value={invitePassword}
                onChange={e => setInvitePassword(e.target.value)}
                autoComplete="new-password"
              />
            ) : null}
            <Select
              label="Rôle"
              value={inviteRole}
              onChange={e => setInviteRole(e.target.value)}
              options={[
                { value: 'super_admin', label: 'Super admin' },
                { value: 'support', label: 'Support' },
              ]}
            />
          </div>
        </div>
      </Modal>

      {/* Désactivation d'un utilisateur (RG-2/RG-3) */}
      <Modal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={toDelete ? `Désactiver ${toDelete.nom}` : 'Désactiver'}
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
              <Button
                variant="danger"
                disabled={!canDelete || deleteBusy}
                isLoading={deleteBusy}
                onClick={() => void confirmDelete()}
              >
                Désactiver définitivement
              </Button>
            </>
          ) : null
        }
      >
        {toDelete ? (
          <div className="space-y-4">
            {deleteError ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {deleteError}
              </p>
            ) : null}
            {deleteSent ? (
              <p
                role="status"
                className="bg-success-bg text-success rounded-xl px-3 py-2 text-sm font-medium"
              >
                Compte désactivé — sessions révoquées et audit tracé.
              </p>
            ) : null}
            {isSelf ? (
              <p
                role="alert"
                className="bg-warning-bg text-warning rounded-xl px-3 py-2 text-sm font-medium"
              >
                Vous ne pouvez pas désactiver votre propre compte (RG-3).
              </p>
            ) : null}
            <DetailGrid
              items={[
                ['Utilisateur', toDelete.nom],
                ['Email', toDelete.email],
                ['Opérateur', toDelete.tenant],
                ['Rôle', toDelete.role],
              ]}
            />
            <Input
              label="Motif de désactivation (obligatoire)"
              placeholder="ex. Départ de l'organisation, doublon de compte…"
              value={motif}
              onChange={e => setMotif(e.target.value)}
            />
            {isDg ? (
              <label className="border-warning/30 bg-warning-bg flex items-start gap-2 rounded-2xl border p-3 text-sm">
                <input
                  type="checkbox"
                  checked={confirmDg}
                  onChange={e => setConfirmDg(e.target.checked)}
                  className="accent-warning mt-0.5 size-4"
                />
                <span className="text-slate-300">
                  Il s&apos;agit d&apos;un <strong>directeur général</strong>. Je confirme la
                  désactivation définitive de ce compte (double confirmation requise).
                </span>
              </label>
            ) : null}
          </div>
        ) : null}
      </Modal>
      {/* Impersonation (migration 0036) — agir en tant que la cible */}
      <Modal
        open={toImpersonate !== null}
        onClose={() => setToImpersonate(null)}
        title={
          toImpersonate
            ? `Se connecter en tant que ${[toImpersonate.lastName, toImpersonate.firstName].filter(Boolean).join(' ') || toImpersonate.email}`
            : 'Impersonation'
        }
        description={
          toImpersonate
            ? `${toImpersonate.nom} · ${toImpersonate.tenant} · ${toImpersonate.role} — chaque action sera tracée à votre nom (audit).`
            : undefined
        }
        footer={
          toImpersonate ? (
            <>
              <Button variant="secondary" onClick={() => setToImpersonate(null)}>
                Annuler
              </Button>
              <Button
                disabled={impBusy}
                isLoading={impBusy}
                onClick={() => void confirmImpersonate()}
              >
                Se connecter en tant que
              </Button>
            </>
          ) : null
        }
      >
        {toImpersonate ? (
          <div className="space-y-4">
            {impError ? (
              <p
                role="alert"
                className="border-danger/20 bg-danger-bg text-danger rounded-xl border px-3 py-2 text-sm font-medium"
              >
                {impError}
              </p>
            ) : null}
            <DetailGrid
              items={[
                ['Utilisateur', toImpersonate.nom],
                ['Email', toImpersonate.email],
                ['Opérateur', toImpersonate.tenant],
                ['Rôle', toImpersonate.role],
              ]}
            />
            <Input
              label="Motif (obligatoire — traçabilité)"
              placeholder="ex. Support opérateur : diagnostic du compte caissier"
              value={impMotif}
              onChange={e => setImpMotif(e.target.value)}
            />
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
