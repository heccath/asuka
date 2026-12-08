// Utilisateurs (test direction) : le DG crée des utilisateurs du tenant avec
// une agence de rattachement et des rôles (US-P-12), change leurs rôles et les
// désactive. Branché sur /api/v1/portal/users/* ; démo en repli.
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
  PhoneInput,
  Select,
  StatCard,
  isValidPhone,
  type Column,
  ActionGroup,
  RecordPanel,
} from '../../../components/ui';
import { ApiError } from '../../../lib/api';
import { startImpersonation } from '../../../lib/auth';
import { fetchRoles, type ApiRole } from '../../../lib/roles';
import { fetchStructures, type ApiStructure } from '../../../lib/structures';
import { fetchUserAudit, type UserAuditEntry } from '../../../lib/user-audit';
import {
  approveTenantUserApi,
  createTenantUserApi,
  fetchTenantUsers,
  rejectTenantUserApi,
  setTenantUserRolesApi,
  setTenantUserStatusApi,
  setUserStructureApi,
  updateUserProfileApi,
  type ApiTenantUser,
} from '../../../lib/utilisateurs';

interface UserRow {
  id: string;
  identifiant: string;
  phone: string | null;
  firstName: string | null;
  lastName: string | null;
  fullName: string;
  roles: string;
  structure: string;
  roleCodes: string[];
  /** Structure de rattachement (agence ou siège). Absent en démo : déduit du nom. */
  structureId?: string | null;
  statut: 'actif' | 'desactive' | 'en_attente' | 'refusee';
}

const DEMO_USERS: UserRow[] = [
  {
    id: 'US-501',
    identifiant: 'm.ndiaye@imf-dakar.sn',
    phone: '+221 77 123 45 67',
    firstName: 'Mamadou',
    lastName: 'Ndiaye',
    fullName: 'Mamadou Ndiaye',
    roles: 'Directeur général',
    structure: 'Siège — Dakar Plateau',
    roleCodes: ['dg'],
    statut: 'actif',
  },
  {
    id: 'US-502',
    identifiant: 'a.cisse@imf-dakar.sn',
    phone: null,
    firstName: 'Awa',
    lastName: 'Cissé',
    fullName: 'Awa Cissé',
    roles: 'Comptable',
    structure: 'Siège — Dakar Plateau',
    roleCodes: ['comptable'],
    statut: 'actif',
  },
  {
    id: 'US-503',
    identifiant: 'o.sarr@imf-dakar.sn',
    phone: '+221 78 456 78 90',
    firstName: 'Oumar',
    lastName: 'Sarr',
    fullName: 'Oumar Sarr',
    roles: 'Caissier',
    structure: 'Agence Dakar — Médina',
    roleCodes: ['caissier'],
    statut: 'actif',
  },
  {
    id: 'US-504',
    identifiant: 'f.ba@imf-dakar.sn',
    phone: null,
    firstName: 'Fatou',
    lastName: 'Ba',
    fullName: 'Fatou Ba',
    roles: 'Agent de crédit',
    structure: 'Agence Dakar — Médina',
    roleCodes: ['agent'],
    statut: 'actif',
  },
  {
    id: 'US-505',
    identifiant: 'n.sy@imf-dakar.sn',
    phone: '+221 76 789 01 23',
    firstName: 'Ndeye',
    lastName: 'Sy',
    fullName: 'Ndeye Sy',
    roles: 'Caissier',
    structure: 'Agence Pikine',
    roleCodes: ['caissier'],
    statut: 'desactive',
  },
];

const STATUS_META: Record<
  UserRow['statut'],
  { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }
> = {
  actif: { label: 'Actif', tone: 'success' },
  desactive: { label: 'Désactivé', tone: 'danger' },
  en_attente: { label: 'En attente', tone: 'warning' },
  refusee: { label: 'Refusée', tone: 'neutral' },
};

export default function UtilisateursPage() {
  const { isDemo, permissions } = useSession();
  const canConfigure = permissions.some(
    p => p.module === 'utilisateurs' && p.action === 'configurer'
  );
  // Double validation (BUG-3-002) — décision réservée à utilisateurs.approuver.
  const canApprove = permissions.some(p => p.module === 'utilisateurs' && p.action === 'approuver');
  const [users, setUsers] = useState<UserRow[]>(DEMO_USERS);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roles, setRoles] = useState<ApiRole[]>([]);
  const [structures, setStructures] = useState<ApiStructure[]>([]);

  // Création.
  const [createOpen, setCreateOpen] = useState(false);
  const [createIdentifiant, setCreateIdentifiant] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createFirstName, setCreateFirstName] = useState('');
  const [createLastName, setCreateLastName] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createStructureId, setCreateStructureId] = useState('');
  const [createRoleCodes, setCreateRoleCodes] = useState<string[]>([]);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Détail / rôles / statut / profil.
  const [selected, setSelected] = useState<UserRow | null>(null);
  const [selectedRoleCodes, setSelectedRoleCodes] = useState<string[]>([]);
  const [selectedFirstName, setSelectedFirstName] = useState('');
  const [selectedLastName, setSelectedLastName] = useState('');
  const [selectedEmail, setSelectedEmail] = useState('');
  const [selectedPhone, setSelectedPhone] = useState('');
  const [selectedStructureId, setSelectedStructureId] = useState('');
  const [structBusy, setStructBusy] = useState(false);
  const [structError, setStructError] = useState<string | null>(null);
  const [structDone, setStructDone] = useState<string | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailDone, setDetailDone] = useState<string | null>(null);

  // Approbation (BUG-3-002) — décision sur un compte en attente.
  const [rejectMotif, setRejectMotif] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);

  // Impersonation (migration 0036) — l'admin opérateur agit en tant qu'un
  // compte de son équipe (motif obligatoire, action tracée à son nom).
  // La cible est son PROPRE état et non `selected` : sinon le modal
  // d'impersonation s'ouvrait avec le modal de détail (open={selected!==null}),
  // et un clic sur « Se connecter » affichait deux modals empilés.
  const [impTarget, setImpTarget] = useState<UserRow | null>(null);
  const [impMotif, setImpMotif] = useState('');
  const [impBusy, setImpBusy] = useState(false);
  const [impError, setImpError] = useState<string | null>(null);
  const [impOpen, setImpOpen] = useState(false);

  // Journal d'audit utilisateur (migration 0037).
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditEntries, setAuditEntries] = useState<UserAuditEntry[]>([]);
  const [auditBusy, setAuditBusy] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const reload = async (): Promise<void> => {
    const list: ApiTenantUser[] = await fetchTenantUsers();
    setUsers(
      list.map(u => {
        const fName = u.firstName ?? '';
        const lName = u.lastName ?? '';
        return {
          id: u.id,
          identifiant: u.email ?? u.phone ?? u.id,
          phone: u.phone,
          firstName: u.firstName,
          lastName: u.lastName,
          fullName: [fName, lName].filter(Boolean).join(' ') || '—',
          roles: u.roles.length > 0 ? u.roles.join(', ') : '—',
          structure: u.structure ?? '—',
          structureId: u.structureId ?? null,
          roleCodes: u.roles,
          statut:
            u.status === 'actif'
              ? 'actif'
              : u.status === 'desactive'
                ? 'desactive'
                : u.status === 'en_attente'
                  ? 'en_attente'
                  : 'refusee',
        };
      })
    );
  };

  useEffect(() => {
    if (isDemo) return;
    void (async () => {
      try {
        await reload();
        setLiveLoaded(true);
        setError(null);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Impossible de charger les utilisateurs.');
      }
      // D11 (phase 5) : « Rôles disponibles » affichait 0 au premier chargement
      // — fetchRoles() n'était appelé qu'à l'ouverture de la modale de
      // création, jamais à l'arrivée sur la page.
      try {
        setRoles(await fetchRoles());
      } catch {
        // Le compteur reste à 0 ; la modale de création retentera l'appel.
      }
    })();
  }, [isDemo]);

  const openCreate = async () => {
    setCreateOpen(true);
    setCreateError(null);
    setCreatePassword('');
    setCreateIdentifiant('');
    setCreatePhone('');
    setCreateFirstName('');
    setCreateLastName('');
    setCreateStructureId('');
    setCreateRoleCodes([]);
    if (isDemo) return;
    try {
      if (roles.length === 0) setRoles(await fetchRoles());
      if (structures.length === 0) setStructures(await fetchStructures());
    } catch (err) {
      setCreateError(
        err instanceof ApiError ? err.message : 'Impossible de charger rôles/structures.'
      );
    }
  };

  const createUser = async () => {
    if (isDemo) {
      const fName = createFirstName.trim();
      const lName = createLastName.trim();
      setUsers(prev => [
        {
          id: `US-${prev.length + 501}`,
          identifiant: createIdentifiant || createPhone,
          phone: createPhone || null,
          firstName: fName || null,
          lastName: lName || null,
          fullName: [fName, lName].filter(Boolean).join(' ') || '—',
          roles: createRoleCodes.join(', '),
          structure: structures.find(s => s.id === createStructureId)?.name ?? '—',
          roleCodes: createRoleCodes,
          statut: 'en_attente',
        },
        ...prev,
      ]);
      setCreateOpen(false);
      return;
    }
    if (!createFirstName.trim() || !createLastName.trim()) {
      setCreateError('Nom et prénom sont requis.');
      return;
    }
    if (!createIdentifiant.trim() && !createPhone.trim()) {
      setCreateError('Email ou téléphone requis.');
      return;
    }
    if (createPhone.trim() && !isValidPhone(createPhone.trim())) {
      setCreateError('Numéro de téléphone invalide — vérifiez le format indiqué sous le champ.');
      return;
    }
    if (createPassword.length > 0 && createPassword.length < 8) {
      setCreateError(
        'Mot de passe : 8 caractères minimum (ou laissez vide pour envoyer une invitation).'
      );
      return;
    }
    if (!createStructureId) {
      setCreateError("Choisissez l'agence de rattachement.");
      return;
    }
    if (createRoleCodes.length === 0) {
      setCreateError('Choisissez au moins un rôle.');
      return;
    }
    setCreateBusy(true);
    setCreateError(null);
    try {
      await createTenantUserApi({
        email: createIdentifiant.includes('@') ? createIdentifiant.trim() : undefined,
        phone: createPhone.trim() || undefined,
        firstName: createFirstName.trim(),
        lastName: createLastName.trim(),
        password: createPassword.length > 0 ? createPassword : undefined,
        structureId: createStructureId,
        roleCodes: createRoleCodes,
      });
      setCreateOpen(false);
      await reload();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Création impossible.');
    } finally {
      setCreateBusy(false);
    }
  };

  const openDetail = (row: UserRow) => {
    setSelected(row);
    setSelectedRoleCodes(row.roleCodes);
    setSelectedFirstName(row.firstName ?? '');
    setSelectedLastName(row.lastName ?? '');
    setSelectedEmail(row.identifiant);
    setSelectedPhone(row.phone ?? '');
    setSelectedStructureId(
      row.structureId ?? structureOptions.find(o => o.label === row.structure)?.value ?? ''
    );
    setStructError(null);
    setStructDone(null);
    setDetailError(null);
    setDetailDone(null);
    setRejectMotif('');
    setRejectOpen(false);
    if (!isDemo && structures.length === 0) {
      fetchStructures()
        .then(setStructures)
        .catch(() => setStructError('Impossible de charger les agences.'));
    }
  };

  const confirmApprove = async () => {
    if (!selected) return;
    if (detailBusy) return;
    setDetailBusy(true);
    setDetailError(null);
    try {
      await approveTenantUserApi(selected.id);
      setDetailDone("Compte approuvé — l'utilisateur peut se connecter.");
      await reload();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Approbation impossible.');
    } finally {
      setDetailBusy(false);
    }
  };

  const confirmReject = async () => {
    if (!selected) return;
    if (!rejectMotif.trim()) {
      setDetailError('Le motif est obligatoire en cas de refus.');
      return;
    }
    if (detailBusy) return;
    setDetailBusy(true);
    setDetailError(null);
    try {
      await rejectTenantUserApi(selected.id, rejectMotif.trim());
      setRejectOpen(false);
      setDetailDone('Compte refusé.');
      await reload();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Refus impossible.');
    } finally {
      setDetailBusy(false);
    }
  };

  const saveProfile = async () => {
    if (!selected) return;
    if (isDemo) {
      setUsers(prev =>
        prev.map(u => {
          if (u.id !== selected.id) return u;
          const fName = selectedFirstName.trim();
          const lName = selectedLastName.trim();
          return {
            ...u,
            firstName: fName || null,
            lastName: lName || null,
            fullName: [fName, lName].filter(Boolean).join(' ') || '—',
            identifiant: selectedEmail.trim() || u.identifiant,
            phone: selectedPhone.trim() || null,
          };
        })
      );
      setDetailDone('Profil enregistré (démo).');
      return;
    }
    setDetailBusy(true);
    setDetailError(null);
    try {
      await updateUserProfileApi(selected.id, {
        firstName: selectedFirstName.trim() || undefined,
        lastName: selectedLastName.trim() || undefined,
        email: selectedEmail.trim() || undefined,
        phone: selectedPhone.trim() || undefined,
      });
      setDetailDone('Profil enregistré.');
      await reload();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
    } finally {
      setDetailBusy(false);
    }
  };

  const saveRoles = async () => {
    if (!selected) return;
    if (isDemo) {
      setUsers(prev =>
        prev.map(u =>
          u.id === selected.id
            ? { ...u, roleCodes: selectedRoleCodes, roles: selectedRoleCodes.join(', ') }
            : u
        )
      );
      setDetailDone('Rôles enregistrés (démo).');
      return;
    }
    if (selectedRoleCodes.length === 0) {
      setDetailError('Au moins un rôle requis.');
      return;
    }
    setDetailBusy(true);
    setDetailError(null);
    try {
      await setTenantUserRolesApi(selected.id, selectedRoleCodes);
      setDetailDone('Rôles enregistrés.');
      await reload();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Enregistrement impossible.');
    } finally {
      setDetailBusy(false);
    }
  };

  const toggleStatus = async () => {
    if (!selected) return;
    if (isDemo) {
      setUsers(prev =>
        prev.map(u =>
          u.id === selected.id ? { ...u, statut: u.statut === 'actif' ? 'desactive' : 'actif' } : u
        )
      );
      setDetailDone('Statut mis à jour (démo).');
      return;
    }
    setDetailBusy(true);
    setDetailError(null);
    try {
      await setTenantUserStatusApi(
        selected.id,
        selected.statut === 'actif' ? 'desactive' : 'actif'
      );
      setDetailDone('Statut mis à jour.');
      await reload();
    } catch (err) {
      setDetailError(err instanceof ApiError ? err.message : 'Mise à jour impossible.');
    } finally {
      setDetailBusy(false);
    }
  };

  /** Nom affiché d'une structure, pour la fiche et la liste. */
  const structureLabel = (id: string): string =>
    structureOptions.find(o => o.value === id)?.label.split(' · ')[0] ?? '—';

  const saveStructure = async () => {
    if (!selected || !selectedStructureId) return;
    const label = structureLabel(selectedStructureId);
    if (isDemo) {
      setUsers(prev =>
        prev.map(u =>
          u.id === selected.id ? { ...u, structureId: selectedStructureId, structure: label } : u
        )
      );
      setSelected(prev =>
        prev ? { ...prev, structureId: selectedStructureId, structure: label } : prev
      );
      setStructDone(`Rattaché à ${label} (démo).`);
      return;
    }
    setStructBusy(true);
    setStructError(null);
    setStructDone(null);
    try {
      await setUserStructureApi(selected.id, selectedStructureId);
      setSelected(prev =>
        prev ? { ...prev, structureId: selectedStructureId, structure: label } : prev
      );
      setStructDone(`Rattaché à ${label}. Les droits de consultation suivent ce périmètre.`);
      await reload();
    } catch (err) {
      setStructError(
        err instanceof ApiError ? err.message : 'Changement de rattachement impossible.'
      );
    } finally {
      setStructBusy(false);
    }
  };

  const openImpersonation = (row: UserRow) => {
    setImpTarget(row);
    setImpMotif('');
    setImpError(null);
    setImpOpen(true);
  };

  const confirmImpersonate = async () => {
    if (!impTarget) return;
    if (!impMotif.trim()) {
      setImpError("Le motif est obligatoire pour ouvrir une session d'impersonation.");
      return;
    }
    if (impBusy) return;
    setImpBusy(true);
    setImpError(null);
    try {
      // `startImpersonation` écrit le jeton impersoné ET sauvegarde le jeton
      // admin (`stashOriginalToken`). La redirection recharge la page : sans
      // cette sauvegarde, l'admin resterait connecté avec ses propres droits.
      await startImpersonation(impTarget.id, impMotif.trim());
      window.location.href = '/bo';
    } catch (err) {
      setImpError(
        err instanceof ApiError ? err.message : "Impossible d'ouvrir la session d'impersonation."
      );
    } finally {
      setImpBusy(false);
    }
  };

  const openAudit = async () => {
    if (!selected) return;
    setAuditOpen(true);
    setAuditBusy(true);
    setAuditError(null);
    setAuditEntries([]);
    try {
      const entries = await fetchUserAudit(selected.id);
      setAuditEntries(entries);
    } catch (err) {
      setAuditError(err instanceof ApiError ? err.message : 'Impossible de charger le journal.');
    } finally {
      setAuditBusy(false);
    }
  };

  const actifs = users.filter(u => u.statut === 'actif').length;
  const enAttente = users.filter(u => u.statut === 'en_attente').length;

  const columns: Column<UserRow>[] = [
    {
      key: 'lastName',
      header: 'Nom',
      sortable: true,
      render: row => <span className="font-medium">{row.lastName || '—'}</span>,
    },
    { key: 'firstName', header: 'Prénom', sortable: true, render: row => row.firstName || '—' },
    { key: 'identifiant', header: 'Identifiant', sortable: true, render: row => row.identifiant },
    { key: 'roles', header: 'Rôles', render: row => row.roles },
    { key: 'structure', header: 'Structure', render: row => row.structure },
    {
      key: 'statut',
      header: 'Statut',
      align: 'center',
      render: row => (
        <Badge tone={STATUS_META[row.statut].tone}>{STATUS_META[row.statut].label}</Badge>
      ),
    },
    // Accès direct à l'impersonation depuis la liste : sans cette colonne,
    // l'admin devait ouvrir le détail de chaque compte pour y trouver le
    // bouton — l'impersonation paraissait absente alors qu'elle existe.
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: row =>
        isDemo || canConfigure ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={row.id === impTarget?.id}
            // stopPropagation : le <tr> est cliquable (onRowClick → openDetail).
            // Sans cela le clic remontait aussi et le modal de détail s'ouvrait
            // par-dessus l'impersonation.
            onClick={e => {
              e.stopPropagation();
              openImpersonation(row);
            }}
          >
            Se connecter
          </Button>
        ) : null,
    },
  ];

  const assignableRoles = roles.filter(r => !r.isTemplate);
  const roleOptions = isDemo
    ? [
        { label: 'Directeur général (dg)', value: 'dg' },
        { label: 'Caissier (caissier)', value: 'caissier' },
        { label: 'Agent de terrain (agent)', value: 'agent' },
        { label: 'Chef d’agence (chef_agence)', value: 'chef_agence' },
        { label: 'Comptable (comptable)', value: 'comptable' },
      ]
    : (assignableRoles.length > 0 ? assignableRoles : roles).map(r => ({
        label: `${r.name} (${r.code})`,
        value: r.code,
      }));

  const structureOptions = isDemo
    ? [
        { label: 'Siège — Dakar Plateau', value: 'st-siege' },
        { label: 'Agence Dakar — Médina', value: 'st-dakar' },
        { label: 'Agence Pikine', value: 'st-pikine' },
      ]
    : structures
        .filter(s => s.active)
        .map(s => ({
          label: `${s.name} · ${s.type === 'siege' ? 'Siège' : 'Agence'}`,
          value: s.id,
        }));

  const toggleRole = (code: string, list: string[], set: (v: string[]) => void) => {
    set(list.includes(code) ? list.filter(c => c !== code) : [...list, code]);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Back-office · Administration"
        title="Utilisateurs"
        description={
          <>
            Équipe de l&apos;opérateur — création avec agence de rattachement et rôles, changement
            de rôles, désactivation. Les permissions effectives sont calculées par le serveur
            (RBAC).
          </>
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

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard
          label="Utilisateurs"
          value={String(users.length)}
          hint={liveLoaded ? 'API' : 'démo'}
          tone="brand"
        />
        <StatCard label="Actifs" value={String(actifs)} tone="success" />
        <StatCard label="En attente" value={String(enAttente)} tone="warning" />
        <StatCard
          label="Désactivés / refusés"
          value={String(users.length - actifs - enAttente)}
          tone="neutral"
        />
        <StatCard
          label="Rôles disponibles"
          value={isDemo ? '4' : String(roles.length)}
          tone="warning"
        />
      </div>

      <Card
        title="Membres de l'équipe"
        subtitle={liveLoaded ? 'Données API' : '5 comptes de démonstration'}
        actions={
          (isDemo || canConfigure) && (
            <Button size="sm" onClick={() => void openCreate()}>
              Nouvel utilisateur
            </Button>
          )
        }
      >
        <DataTable
          columns={columns}
          data={users}
          rowKey={r => r.id}
          emptyMessage="Aucun utilisateur."
          onRowClick={row => openDetail(row)}
        />
      </Card>

      {/* Création */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nouvel utilisateur"
        description={
          isDemo
            ? 'Mode démo : ajout à la liste locale.'
            : "Le compte est créé en attente d'approbation par un décideur (double validation). Laissez le mot de passe vide pour envoyer une invitation par email."
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Annuler
            </Button>
            <Button isLoading={createBusy} disabled={createBusy} onClick={() => void createUser()}>
              {createPassword.length > 0 ? 'Créer le compte' : "Envoyer l'invitation"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {createError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {createError}
            </p>
          ) : null}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Nom (famille)"
              value={createLastName}
              onChange={e => setCreateLastName(e.target.value)}
              placeholder="ex. Ndiaye"
              autoComplete="family-name"
            />
            <Input
              label="Prénom(s)"
              value={createFirstName}
              onChange={e => setCreateFirstName(e.target.value)}
              placeholder="ex. Mamadou"
              autoComplete="given-name"
            />
          </div>
          <Input
            label="Email"
            type="email"
            value={createIdentifiant}
            onChange={e => setCreateIdentifiant(e.target.value)}
            placeholder="caissier@imf.sn"
          />
          <PhoneInput
            label="Téléphone"
            value={createPhone}
            onChange={setCreatePhone}
            error={
              createPhone.trim() && !isValidPhone(createPhone.trim())
                ? 'Numéro incomplet pour le pays choisi.'
                : undefined
            }
          />
          <p className="text-muted -mt-2 text-xs">
            Email ou téléphone requis (les deux possibles).
          </p>
          <Input
            label="Mot de passe (optionnel)"
            type="password"
            value={createPassword}
            onChange={e => setCreatePassword(e.target.value)}
            autoComplete="new-password"
            hint="Laissez vide pour envoyer une invitation. Sinon, 8 caractères minimum."
          />
          <Select
            label="Agence de rattachement"
            value={createStructureId}
            onChange={e => setCreateStructureId(e.target.value)}
            placeholder="Choisir une structure"
            options={structureOptions}
          />
          <div>
            <p className="text-ink mb-1.5 text-sm font-medium">Rôles</p>
            <div className="flex flex-wrap gap-2">
              {roleOptions.map(o => (
                <label
                  key={o.value}
                  className="has-checked:border-primary-400 has-checked:bg-accent-soft border-hairline text-ink flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm"
                >
                  <input
                    type="checkbox"
                    checked={createRoleCodes.includes(o.value)}
                    onChange={() => toggleRole(o.value, createRoleCodes, setCreateRoleCodes)}
                    className="accent-primary-600"
                  />
                  {o.label}
                </label>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      {/* Fiche d'un utilisateur : profil, rôles et gestion séparés */}
      {selected ? (
        <RecordPanel
          open
          onClose={() => setSelected(null)}
          title={
            [selected.lastName, selected.firstName].filter(Boolean).join(' ') ||
            selected.identifiant
          }
          subtitle={`${selected.identifiant} · ${selected.structure}`}
          tabs={[
            {
              id: 'profil',
              label: 'Profil',
              content: (
                <div className="space-y-5">
                  {detailError ? (
                    <p
                      role="alert"
                      className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {detailError}
                    </p>
                  ) : null}
                  {detailDone ? (
                    <p
                      role="status"
                      className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium"
                    >
                      {detailDone}
                    </p>
                  ) : null}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                      label="Nom (famille)"
                      value={selectedLastName}
                      onChange={e => setSelectedLastName(e.target.value)}
                      placeholder="ex. Ndiaye"
                      autoComplete="family-name"
                    />
                    <Input
                      label="Prénom(s)"
                      value={selectedFirstName}
                      onChange={e => setSelectedFirstName(e.target.value)}
                      placeholder="ex. Mamadou"
                      autoComplete="given-name"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                      label="Email"
                      type="email"
                      value={selectedEmail}
                      onChange={e => setSelectedEmail(e.target.value)}
                      placeholder="caissier@imf.sn"
                    />
                    <PhoneInput
                      label="Téléphone"
                      value={selectedPhone}
                      onChange={setSelectedPhone}
                      error={
                        selectedPhone.trim() && !isValidPhone(selectedPhone.trim())
                          ? 'Numéro incomplet pour le pays choisi.'
                          : undefined
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-muted text-sm">
                      Statut{' '}
                      <Badge tone={STATUS_META[selected.statut ?? 'actif'].tone}>
                        {STATUS_META[selected.statut ?? 'actif'].label}
                      </Badge>
                    </p>
                    {(isDemo || canConfigure) && selected.statut !== 'en_attente' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        isLoading={detailBusy}
                        disabled={detailBusy}
                        onClick={() => void saveProfile()}
                      >
                        Enregistrer le profil
                      </Button>
                    ) : null}
                  </div>
                  {(isDemo || canConfigure) && selected.statut !== 'en_attente' ? (
                    <section
                      aria-labelledby="user-structure"
                      className="border-hairline space-y-3 border-t pt-5"
                    >
                      <div>
                        <h3 id="user-structure" className="text-ink text-sm font-semibold">
                          Agence ou siège de rattachement
                        </h3>
                        <p className="text-muted mt-0.5 text-xs">
                          Actuellement : {selected.structure}. Le changement déplace le compte vers
                          la nouvelle structure ; les données visibles suivent ce périmètre.
                        </p>
                      </div>
                      {structError ? (
                        <p
                          role="alert"
                          className="bg-danger-bg text-danger rounded-lg px-3 py-2 text-sm font-medium"
                        >
                          {structError}
                        </p>
                      ) : null}
                      {structDone ? (
                        <p
                          role="status"
                          className="bg-success-bg text-success rounded-lg px-3 py-2 text-sm font-medium"
                        >
                          {structDone}
                        </p>
                      ) : null}
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                        <div className="flex-1">
                          <Select
                            label="Nouvelle structure"
                            value={selectedStructureId}
                            onChange={e => setSelectedStructureId(e.target.value)}
                            placeholder="Choisir une agence ou un siège"
                            options={structureOptions}
                          />
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          isLoading={structBusy}
                          disabled={
                            structBusy ||
                            !selectedStructureId ||
                            selectedStructureId ===
                              (selected.structureId ??
                                structureOptions.find(o => o.label === selected.structure)
                                  ?.value) ||
                            (!isDemo && structureOptions.length === 0)
                          }
                          onClick={() => void saveStructure()}
                        >
                          Changer de rattachement
                        </Button>
                      </div>
                    </section>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'roles',
              label: 'Rôles',
              content: (
                <div className="space-y-5">
                  <p className="text-muted text-sm">
                    Les rôles déterminent les écrans et les actions accessibles.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {roleOptions.map(o => (
                      <label
                        key={o.value}
                        className="has-checked:border-accent has-checked:bg-accent-soft border-border text-ink flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm"
                      >
                        <input
                          type="checkbox"
                          checked={selectedRoleCodes.includes(o.value)}
                          onChange={() =>
                            toggleRole(o.value, selectedRoleCodes, setSelectedRoleCodes)
                          }
                          className="accent-primary-600"
                        />
                        {o.label}
                      </label>
                    ))}
                  </div>
                  {(isDemo || canConfigure) && selected.statut !== 'en_attente' ? (
                    <div className="flex justify-end">
                      <Button
                        variant="secondary"
                        size="sm"
                        isLoading={detailBusy}
                        disabled={detailBusy}
                        onClick={() => void saveRoles()}
                      >
                        Enregistrer les rôles
                      </Button>
                    </div>
                  ) : null}
                </div>
              ),
            },
            {
              id: 'gerer',
              label: 'Gérer',
              content: (
                <div className="space-y-8">
                  {selected.statut === 'en_attente' && (isDemo || canApprove) ? (
                    <ActionGroup
                      title="Demande d'accès"
                      items={[
                        {
                          label: 'Approuver le compte',
                          description: 'L’utilisateur peut se connecter immédiatement.',
                          disabled: detailBusy,
                          onClick: () => void confirmApprove(),
                        },
                        {
                          label: 'Refuser le compte',
                          description: 'Un motif est obligatoire. Le compte n’est pas créé.',
                          tone: 'danger',
                          disabled: detailBusy,
                          onClick: () => setRejectOpen(true),
                        },
                      ]}
                    />
                  ) : null}
                  {(isDemo || canConfigure) && selected.statut !== 'en_attente' ? (
                    <ActionGroup
                      title="Accès"
                      items={[
                        selected.statut === 'actif'
                          ? {
                              label: 'Désactiver le compte',
                              description:
                                'L’utilisateur ne peut plus se connecter. Ses données restent.',
                              tone: 'danger',
                              disabled: detailBusy,
                              onClick: () => void toggleStatus(),
                            }
                          : {
                              label: 'Réactiver le compte',
                              description: 'L’utilisateur retrouve l’accès à ses écrans.',
                              disabled: detailBusy,
                              onClick: () => void toggleStatus(),
                            },
                        {
                          label: 'Se connecter en tant que',
                          description:
                            'Agir à la place de cet utilisateur. Motif obligatoire, tracé dans le journal.',
                          onClick: () => openImpersonation(selected),
                        },
                      ]}
                    />
                  ) : null}
                  {isDemo || canConfigure ? (
                    <ActionGroup
                      title="Traçabilité"
                      items={[
                        {
                          label: 'Journal d’audit',
                          description: 'Toutes les actions faites sur ce compte.',
                          onClick: () => void openAudit(),
                        },
                      ]}
                    />
                  ) : null}
                </div>
              ),
            },
          ]}
        />
      ) : null}

      {/* Impersonation (migration 0036) — agir en tant que la cible */}
      <Modal
        open={impOpen}
        onClose={() => {
          setImpOpen(false);
          setImpTarget(null);
        }}
        title={
          impTarget
            ? `Se connecter en tant que ${[impTarget.lastName, impTarget.firstName].filter(Boolean).join(' ') || impTarget.identifiant}`
            : 'Impersonation'
        }
        description={
          impTarget
            ? `${impTarget.identifiant} · ${impTarget.structure} · Chaque action sera tracée à votre nom (audit).`
            : 'Chaque action effectuée sera tracée à votre nom (audit).'
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setImpOpen(false);
                setImpTarget(null);
              }}
            >
              Annuler
            </Button>
            <Button
              isLoading={impBusy}
              disabled={impBusy}
              onClick={() => void confirmImpersonate()}
            >
              Se connecter en tant que
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {impError ? (
            <p
              role="alert"
              className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
            >
              {impError}
            </p>
          ) : null}
          <Input
            label="Motif (obligatoire — traçabilité)"
            placeholder="ex. Support : diagnostic du compte caissier"
            value={impMotif}
            onChange={e => setImpMotif(e.target.value)}
          />
        </div>
      </Modal>

      {/* Journal d'audit utilisateur */}
      <Modal
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        title={selected ? `Journal d'audit — ${selected.identifiant}` : "Journal d'audit"}
      >
        {auditBusy ? (
          <p className="text-muted text-sm">Chargement du journal…</p>
        ) : auditError ? (
          <p
            role="alert"
            className="bg-danger-bg text-danger rounded-xl px-3 py-2 text-sm font-medium"
          >
            {auditError}
          </p>
        ) : auditEntries.length === 0 ? (
          <p className="text-muted text-sm">Aucune activité enregistrée pour cet utilisateur.</p>
        ) : (
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {auditEntries.map(entry => (
              <div
                key={entry.id}
                className="border-hairline bg-elevated rounded-xl border px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-ink text-xs font-medium">{entry.action}</span>
                  <span className="text-muted shrink-0 text-xs">
                    {new Date(entry.createdAt).toLocaleString('fr-SN')}
                  </span>
                </div>
                <p className="text-muted mt-0.5 text-xs">
                  {entry.entityType}
                  {entry.entityId ? ` · ${entry.entityId.slice(0, 8)}…` : ''}
                  {entry.terminal ? ` · ${entry.terminal}` : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Refus d'un compte en attente — motif obligatoire (BUG-3-002). */}
      <Modal
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title="Refuser le compte"
        description={
          selected
            ? `${selected.fullName} (${selected.identifiant}) — le motif est notifié au demandeur.`
            : ''
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectOpen(false)}>
              Annuler
            </Button>
            <Button
              variant="danger"
              isLoading={detailBusy}
              disabled={detailBusy}
              onClick={() => void confirmReject()}
            >
              Confirmer le refus
            </Button>
          </>
        }
      >
        <Input
          label="Motif du refus"
          value={rejectMotif}
          onChange={e => setRejectMotif(e.target.value)}
          placeholder="ex. Doublon suspecté, informations à vérifier…"
        />
      </Modal>
    </div>
  );
}
