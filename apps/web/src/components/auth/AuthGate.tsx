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
import { logout as apiLogout, stopImpersonation as apiStopImpersonation } from '../../lib/auth';
import { filterMenu, type MenuGroup } from '../../lib/menu';
import { clearSession, getToken, isDemoSession } from '../../lib/session';
import { applyBrandColor } from '../../lib/theme';
import { SplashLoader } from '../ui/Loader';

export interface SessionUser {
  name: string;
  roleLabel: string;
  email: string;
  roles: { code: string; name: string }[];
}

export interface Session {
  status: 'loading' | 'ready' | 'anonymous' | 'error';
  user: SessionUser | null;
  groups: MenuGroup[];
  operator: {
    id: string;
    name: string;
    code: string;
    logoUrl: string | null;
    primaryColor: string | null;
  } | null;
  structure: { id: string; name: string; type: string } | null;
  permissions: { module: string; action: string }[];
  isDemo: boolean;
  /** Avertissement affiché quand on est en repli démo (API injoignable). */
  demoNotice: string | null;
  /** Acteur réel d'une session d'impersonation (migration 0036), sinon null. */
  impersonatedBy: { id: string; email: string | null } | null;
  /** Met fin à l'impersonation et restaure le compte original. */
  stopImpersonation: () => Promise<void>;
  logout: () => Promise<void>;
}

const EMPTY_SESSION: Session = {
  status: 'loading',
  user: null,
  groups: [],
  operator: null,
  structure: null,
  permissions: [],
  isDemo: false,
  demoNotice: null,
  impersonatedBy: null,
  stopImpersonation: () => Promise.resolve(),
  logout: () => Promise.resolve(),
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
  roles: [{ code: 'dg', name: 'Directeur général' }],
};

interface MePayload {
  user: {
    id: string;
    email: string | null;
    phone: string | null;
    level: string;
    status: string;
    mfaEnabled: boolean;
    roles: { code: string; name: string }[];
  };
  impersonatedBy: { id: string; email: string | null } | null;
  structure: { id: string; name: string; type: string } | null;
  operator: {
    id: string;
    name: string;
    code: string;
    logoUrl: string | null;
    primaryColor: string | null;
  } | null;
  permissions: { module: string; action: string }[];
  menu: { module: string; label: string; route: string; group: string }[];
}

function groupServerMenu(entries: MePayload['menu']): MenuGroup[] {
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
    case 'admin':
      // Opérateur unique : le rôle `super_admin` est l'administrateur de
      // l'opérateur (il n'y a plus de niveau « plateforme », ADR-007).
      return 'Administrateur';
    case 'caissier':
      return 'Caissier';
    case 'agent':
      return 'Agent de terrain';
    default:
      return 'Opérateur';
  }
}

/** Écran de chargement pendant la résolution de session — design system. */
function Splash() {
  return <SplashLoader />;
}

/** Écran d'erreur (BUG B19) : l'API est joignable mais refuse la requête —
 *  jamais de repli démo silencieux ici. Propose de réinitialiser le
 *  périmètre de consultation posé (cause la plus fréquente : une structure
 *  devenue invalide pour cet acteur) puis de réessayer, ou de se
 *  déconnecter. */
function ErrorScreen({ message, onLogout }: { message: string; onLogout: () => void }) {
  const resetScopeAndRetry = () => {
    try {
      window.localStorage.removeItem('asuka.scope.structure');
    } catch {
      // Stockage indisponible — on tente quand même le rechargement.
    }
    window.location.reload();
  };
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-primary-900 max-w-md text-sm font-medium">{message}</p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={resetScopeAndRetry}
          className="bg-accent-solid hover:bg-primary-700 text-on-accent rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
        >
          Réinitialiser le périmètre et réessayer
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="border-primary-300 text-primary-800 rounded-lg border px-4 py-2 text-sm font-semibold"
        >
          Se déconnecter
        </button>
      </div>
    </div>
  );
}

export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<Session['status']>('loading');
  const [user, setUser] = useState<SessionUser | null>(null);
  const [groups, setGroups] = useState<MenuGroup[]>([]);
  const [operator, setOperator] = useState<Session['operator']>(null);
  const [structure, setStructure] = useState<Session['structure']>(null);
  const [permissions, setPermissions] = useState<Session['permissions']>([]);
  const [isDemo, setIsDemo] = useState(false);
  const [demoNotice, setDemoNotice] = useState<string | null>(null);
  const [impersonatedBy, setImpersonatedBy] = useState<Session['impersonatedBy']>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      if (isDemoSession()) {
        setIsDemo(true);
        setUser(DEMO_USER);
        setGroups(filterMenu(DEMO_PERMISSIONS));
        setOperator({
          id: 'demo',
          name: 'IMF Dakar',
          code: 'DEMO',
          logoUrl: null,
          primaryColor: null,
        });
        setStructure({ id: 'demo-siege', name: 'Siège — IMF Dakar', type: 'siege' });
        setPermissions(DEMO_PERMISSIONS);
        setImpersonatedBy(null);
        applyBrandColor(null);
        setStatus('ready');
        return;
      }

      const token = getToken();
      if (!token) {
        setStatus('anonymous');
        return;
      }

      try {
        const me = await apiFetch<MePayload>('/api/v1/me');
        if (cancelled) return;
        // Opérateur unique (ADR-007) : pas de cas particulier selon le niveau,
        // la console plateforme a disparu.
        // On pose la session AVANT de rediriger — sinon le statut reste
        // 'loading' et l'écran de chargement (logo centré) reste affiché.
        setUser({
          name: me.user.email ?? me.user.phone ?? 'Utilisateur',
          roleLabel: roleLabel(me.user.level),
          email: me.user.email ?? me.user.phone ?? '—',
          roles: me.user.roles ?? [],
        });
        setGroups(me.menu.length > 0 ? groupServerMenu(me.menu) : filterMenu(me.permissions));
        setOperator(
          me.operator
            ? {
                id: me.operator.id,
                name: me.operator.name,
                code: me.operator.code,
                logoUrl: me.operator.logoUrl ?? null,
                primaryColor: me.operator.primaryColor ?? null,
              }
            : null
        );
        applyBrandColor(me.operator?.primaryColor ?? null);
        setStructure(
          me.structure
            ? { id: me.structure.id, name: me.structure.name, type: me.structure.type }
            : null
        );
        setPermissions(me.permissions);
        setImpersonatedBy(me.impersonatedBy ?? null);
        setStatus('ready');
        // Opérateur unique (ADR-007) : tout le monde atterrit au back-office.
        // La console plateforme /pf n'existe plus.
        if (window.location.pathname.startsWith('/pf')) {
          router.replace('/bo');
        }
        return;
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 401) {
          clearSession();
          setStatus('anonymous');
          return;
        }
        // BUG B19 (campagne de recette) : l'API JOIGNABLE qui refuse la
        // requête (403 notamment — ex. périmètre de consultation posé
        // devenu invalide pour cet acteur) ne doit JAMAIS retomber
        // silencieusement sur des données fictives : un acteur authentifié
        // croirait alors voir de vraies données alors qu'elles sont
        // inventées. Seule une API réellement INJOIGNABLE (échec réseau,
        // donc pas un ApiError — la réponse HTTP elle-même n'existe pas)
        // justifie le repli démo explicite.
        if (err instanceof ApiError) {
          setErrorMessage(
            `Impossible de charger votre session (${err.status} ${err.code}) : ${err.message}`
          );
          setStatus('error');
          return;
        }
        // API injoignable (réseau, serveur down) → repli démo explicite.
        setIsDemo(true);
        setDemoNotice('Mode démo — API injoignable : les données affichées sont fictives.');
        setUser(DEMO_USER);
        setGroups(filterMenu(DEMO_PERMISSIONS));
        setOperator({
          id: 'demo',
          name: 'IMF Dakar',
          code: 'DEMO',
          logoUrl: null,
          primaryColor: null,
        });
        setStructure({ id: 'demo-siege', name: 'Siège — IMF Dakar', type: 'siege' });
        setPermissions(DEMO_PERMISSIONS);
        setImpersonatedBy(null);
        applyBrandColor(null);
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

  const handleStopImpersonation = useCallback(async () => {
    await apiStopImpersonation();
    setStatus('loading');
    window.location.href = '/';
  }, []);

  const value = useMemo<Session>(
    () => ({
      status,
      user,
      groups,
      operator,
      structure,
      permissions,
      isDemo,
      demoNotice,
      impersonatedBy,
      stopImpersonation: handleStopImpersonation,
      logout: handleLogout,
    }),
    [
      status,
      user,
      groups,
      operator,
      structure,
      permissions,
      isDemo,
      demoNotice,
      impersonatedBy,
      handleLogout,
      handleStopImpersonation,
    ]
  );

  if (status === 'loading') return <Splash />;
  if (status === 'anonymous') return null; // redirection /login en cours
  if (status === 'error') {
    return (
      <ErrorScreen
        message={errorMessage ?? 'Impossible de charger votre session.'}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <SessionContext.Provider value={value}>
      {impersonatedBy ? (
        <div className="border-primary-300 bg-accent-soft text-primary-800 sticky top-0 z-50 flex items-center justify-between gap-3 border-b px-4 py-2 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <svg aria-hidden className="size-4" viewBox="0 0 20 20" fill="currentColor">
              <path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm-4.5 7a4.5 4.5 0 0 1 9 0 .75.75 0 0 1-.75.75h-7.5A.75.75 0 0 1 2.5 15Zm10.5-1.25a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 0 1.5h-3a.75.75 0 0 1-.75-.75Zm.75-2.5h2.25a.75.75 0 0 0 0-1.5h-2.25a.75.75 0 0 0 0 1.5Z" />
            </svg>
            Vous agissez en tant que <strong>{user?.email ?? 'ce compte'}</strong>
            {impersonatedBy.email ? <> — session ouverte par {impersonatedBy.email}</> : null}.
            Chaque action est tracée à votre nom.
          </p>
          <button
            type="button"
            onClick={() => void handleStopImpersonation()}
            className="bg-accent-solid hover:bg-primary-700 text-on-accent rounded-lg px-3 py-1 text-xs font-semibold transition-colors"
          >
            Revenir à mon compte
          </button>
        </div>
      ) : null}
      {children}
    </SessionContext.Provider>
  );
}
