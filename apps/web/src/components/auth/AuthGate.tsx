'use client';

// Gardien de session du back-office / console (refonte) :
//   - aucun jeton ni mode démo  → redirection /login ;
//   - mode démo                 → utilisateur démo (données fictives) ;
//   - jeton présent             → chargement de /api/v1/me (profil + menu
//                                 serveur) ; 401 → déconnexion ; API injoignable
//                                 → repli démo avec bandeau d'avertissement.
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { ApiError, apiFetch } from '../../lib/api';
import { logout as apiLogout } from '../../lib/auth';
import { filterMenu, type MenuGroup } from '../../lib/menu';
import { clearSession, getToken, isDemoSession } from '../../lib/session';

export interface SessionUser {
  name: string;
  roleLabel: string;
  email: string;
}

export interface Session {
  status: 'loading' | 'ready' | 'anonymous';
  user: SessionUser | null;
  groups: MenuGroup[];
  tenant: { id: string; name: string; code: string } | null;
  structure: { id: string; name: string; type: string } | null;
  permissions: { module: string; action: string }[];
  isDemo: boolean;
  /** Avertissement affiché quand on est en repli démo (API injoignable). */
  demoNotice: string | null;
  logout: () => Promise<void>;
}

const EMPTY_SESSION: Session = {
  status: 'loading',
  user: null,
  groups: [],
  tenant: null,
  structure: null,
  permissions: [],
  isDemo: false,
  demoNotice: null,
  logout: async () => undefined,
};

const SessionContext = createContext<Session>(EMPTY_SESSION);

export function useSession(): Session {
  return useContext(SessionContext);
}

// --- Utilisateur démo (données fictives des écrans, sans backend) ----------
const DEMO_MODULES = [
  'tableau_de_bord',
  'prospects',
  'clients',
  'demandes',
  'credits',
  'groupes',
  'tontines',
  'epargne',
  'caisse',
  'recouvrement',
  'comptabilite',
  'reporting',
  'notifications',
  'utilisateurs',
  'roles',
  'parametrage',
];
const DEMO_PERMISSIONS = DEMO_MODULES.flatMap(module =>
  ['lire', 'creer', 'modifier'].map(action => ({ module, action }))
);

const DEMO_USER: SessionUser = {
  name: 'Mamadou Ndiaye',
  roleLabel: 'Super admin opérateur',
  email: 'm.ndiaye@imf-dakar.sn',
};

interface MePayload {
  user: {
    id: string;
    email: string;
    phone: string | null;
    level: string;
    status: string;
    mfaEnabled: boolean;
  };
  structure: { id: string; name: string; type: string } | null;
  tenant: { id: string; name: string; code: string } | null;
  permissions: { module: string; action: string }[];
  menu: { module: string; label: string; route: string; group: string }[];
}

function groupServerMenu(
  entries: MePayload['menu']
): MenuGroup[] {
  const map = new Map<string, MenuGroup>();
  for (const entry of entries) {
    const group = map.get(entry.group) ?? { name: entry.group, entries: [] };
    group.entries.push({
      module: entry.module,
      label: entry.label,
      route: entry.route,
      group: entry.group,
    });
    map.set(entry.group, group);
  }
  return [...map.values()];
}

function roleLabel(level: string): string {
  switch (level) {
    case 'superadmin':
    case 'plateforme':
      return 'Super admin plateforme';
    case 'admin':
      return 'Admin opérateur';
    case 'caissier':
      return 'Caissier';
    case 'agent':
      return 'Agent de terrain';
    default:
      return 'Opérateur';
  }
}

/** Écran de chargement pendant la résolution de session. */
function Splash() {
  return (
    <div className="grid min-h-screen place-items-center bg-slate-50">
      <div className="flex flex-col items-center gap-4">
        <span className="from-primary-500 to-primary-700 grid size-12 place-items-center rounded-xl bg-gradient-to-br text-lg font-bold text-white shadow-glow">
          A
        </span>
        <p className="text-sm text-slate-500">Chargement…</p>
      </div>
    </div>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<Session['status']>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [groups, setGroups] = useState<MenuGroup[]>([]);
  const [tenant, setTenant] = useState<Session['tenant']>(null);
  const [structure, setStructure] = useState<Session['structure']>(null);
  const [permissions, setPermissions] = useState<Session['permissions']>([]);
  const [isDemo, setIsDemo] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      if (isDemoSession()) {
        setIsDemo(true);
        setUser(DEMO_USER);
        setGroups(filterMenu(DEMO_PERMISSIONS));
        setTenant({ id: 'demo', name: 'IMF Dakar', code: 'DEMO' });
        setStructure({ id: 'demo-siege', name: 'Siège — IMF Dakar', type: 'siege' });
        setPermissions(DEMO_PERMISSIONS);
        setStatus('ready');
        return;
      }

      const token = getToken();      if (!token) {
        setStatus('anonymous');
        return;
      }

      try {
        const me = await apiFetch<MePayload>('/api/v1/me');
        if (cancelled) return;
        // Super admin plateforme (sans tenant) : sa place est la console /pf.
        // On pose la session AVANT de rediriger — sinon le statut reste
        // 'loading' et l'écran de chargement (logo centré) reste affiché.
        setUser({
          name: me.user.email,
          roleLabel: roleLabel(me.user.level),
          email: me.user.email,
        });
        setGroups(
          me.menu.length > 0 ? groupServerMenu(me.menu) : filterMenu(me.permissions)
        );
        setTenant(me.tenant ? { id: me.tenant.id, name: me.tenant.name, code: me.tenant.code } : null);
        setStructure(
          me.structure
            ? { id: me.structure.id, name: me.structure.name, type: me.structure.type }
            : null
        );
        setPermissions(me.permissions);
        setStatus('ready');
        if (me.user.level === 'plateforme') {
          router.replace('/pf');
        }
        return;
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
          setStatus('anonymous');
          return;
        }
        // API injoignable (réseau, serveur down) → repli démo explicite.
        setIsDemo(true);
        setDemoNotice('Mode démo — API injoignable : les données affichées sont fictives.');
        setUser(DEMO_USER);
        setGroups(filterMenu(DEMO_PERMISSIONS));
        setTenant({ id: 'demo', name: 'IMF Dakar', code: 'DEMO' });
        setStructure({ id: 'demo-siege', name: 'Siège — IMF Dakar', type: 'siege' });
        setPermissions(DEMO_PERMISSIONS);
        setStatus('ready');
      }
    };

    void boot();

    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    if (status === 'anonymous') router.replace('/login');
  }, [status, router]);

  const handleLogout = useCallback(async () => {
    await apiLogout();
    setStatus('anonymous');
  }, []);

  const value = useMemo<Session>(
    () => ({
      status,
      user,
      groups,
      tenant,
      structure,
      permissions,
      isDemo,
      demoNotice,
      logout: handleLogout,
    }),
    [status, user, groups, tenant, structure, permissions, isDemo, demoNotice, handleLogout]
  );

  if (status === 'loading') return <Splash />;
  if (status === 'anonymous') return null; // redirection /login en cours

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
