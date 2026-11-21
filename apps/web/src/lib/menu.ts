// Définition du menu back-office (SP2-T3 — actors.md §6.1).
// Le menu est un REFLET des permissions serveur : `/api/v1/me` renvoie
// `menu` déjà filtré (route me.ts). En mode démo (sans backend branché),
// le filtre est appliqué sur les permissions passées en prop.
export interface MenuEntry {
  module: string;
  label: string;
  route: string;
  group: string;
  icon?: string;
}

export interface MenuGroup {
  name: string;
  entries: MenuEntry[];
}

export const MENU_DEFINITION: MenuEntry[] = [
  { module: 'tableau_de_bord', label: 'Tableau de bord', route: '/bo', group: 'Pilotage' },
  { module: 'parametrage', label: 'Agences', route: '/bo/agences', group: 'Configuration' },
  { module: 'parametrage', label: 'Paramètres', route: '/bo/parametrage', group: 'Configuration' },
  { module: 'parametrage', label: 'Portail', route: '/bo/portail', group: 'Configuration' },
  { module: 'clients', label: 'Imports', route: '/bo/imports', group: 'Clients' },
  {
    module: 'parametrage',
    label: 'Intégrations',
    route: '/bo/integrations',
    group: 'Configuration',
  },
  { module: 'parametrage', label: 'Sauvegardes', route: '/bo/sauvegardes', group: 'Configuration' },
  {
    module: 'utilisateurs',
    label: 'Utilisateurs',
    route: '/bo/utilisateurs',
    group: 'Équipe',
  },
  { module: 'roles', label: 'Rôles & permissions', route: '/bo/roles', group: 'Équipe' },
  { module: 'roles', label: 'Profils', route: '/bo/profils', group: 'Équipe' },
  { module: 'prospects', label: 'Prospects', route: '/bo/prospects', group: 'Clients' },
  { module: 'clients', label: 'Clients', route: '/bo/clients', group: 'Clients' },
  { module: 'demandes', label: 'Demandes de crédit', route: '/bo/demandes', group: 'Crédits' },
  { module: 'credits', label: 'Crédits', route: '/bo/credits', group: 'Crédits' },
  { module: 'groupes', label: 'Groupes solidaires', route: '/bo/groupes', group: 'Crédits' },
  { module: 'tontines', label: 'Tontines', route: '/bo/tontines', group: 'Épargne' },
  { module: 'epargne', label: 'Épargne', route: '/bo/epargne', group: 'Épargne' },
  { module: 'caisse', label: 'Caisse', route: '/bo/caisse', group: 'Caisse' },
  {
    module: 'remboursements',
    label: 'Remboursements',
    route: '/bo/remboursements',
    group: 'Crédits',
  },
  { module: 'recouvrement', label: 'Recouvrement', route: '/bo/recouvrement', group: 'Caisse' },
  { module: 'comptabilite', label: 'Comptabilité', route: '/bo/comptabilite', group: 'Finances' },
  { module: 'reporting', label: 'Reporting', route: '/bo/reporting', group: 'Finances' },
  { module: 'facturation', label: 'Facturation', route: '/bo/facturation', group: 'Finances' },
  {
    module: 'notifications',
    label: 'Notifications',
    route: '/bo/notifications',
    group: 'Suivi',
  },
  { module: 'notifications', label: 'Campagnes', route: '/bo/campagnes', group: 'Suivi' },
];

/** Filtre le menu par les permissions (module → action 'lire' requis). */
export function filterMenu(
  permissions: { module: string; action: string }[],
  definition: MenuEntry[] = MENU_DEFINITION
): MenuGroup[] {
  const can = (module: string): boolean =>
    permissions.some(p => p.module === module && p.action === 'lire');
  const groups = new Map<string, MenuEntry[]>();
  for (const entry of definition) {
    if (!can(entry.module)) continue;
    const list = groups.get(entry.group) ?? [];
    list.push(entry);
    groups.set(entry.group, list);
  }
  return [...groups.entries()].map(([name, entries]) => ({ name, entries }));
}
