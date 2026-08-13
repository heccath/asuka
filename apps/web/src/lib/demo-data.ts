// Données de démonstration partagées du back-office : la liste des clients et
// des prospects sert à la fois aux listes (/bo/clients, /bo/prospects) et à la
// page dossier /bo/clients/[id] — la page dossier résout l'identité réelle du
// dossier demandé, plus jamais de données codées en dur.

export interface DemoClient {
  id: string;
  nom: string;
  telephone: string;
  agence: string;
  encours: number;
  statut: 'actif' | 'en_retard' | 'solde' | 'gele';
}

export interface DemoProspect {
  id: string;
  nom: string;
  telephone: string;
  agence: string;
  statut: string;
  documents: number;
}

export type Dossier = DemoClient | DemoProspect;

export function isClient(d: Dossier): d is DemoClient {
  return 'encours' in d;
}

export const CLIENT_STATUS_LABEL: Record<DemoClient['statut'], string> = {
  actif: 'Actif',
  en_retard: 'En retard',
  solde: 'Soldé',
  gele: 'Gelé (AML)',
};

export const PROSPECT_STATUS_LABEL: Record<string, string> = {
  a_valider: 'À valider',
  pieces_demandees: 'Pièces demandées',
  valide: 'Validé',
  refuse: 'Refusé',
};

export const DEMO_CLIENTS: DemoClient[] = [
  { id: 'CL-1001', nom: 'DIALLO Awa', telephone: '+221 77 111 11 11', agence: 'Agence Dakar Centre', encours: 312_500, statut: 'actif' },
  { id: 'CL-1002', nom: 'SARR Oumar', telephone: '+221 78 222 22 22', agence: 'Agence Pikine', encours: 450_000, statut: 'en_retard' },
  { id: 'CL-1003', nom: 'BA Fatou', telephone: '+221 76 333 33 33', agence: 'Agence Guédiawaye', encours: 187_500, statut: 'actif' },
  { id: 'CL-1004', nom: 'KANE Moussa', telephone: '+221 70 444 44 44', agence: 'Agence Dakar Centre', encours: 0, statut: 'solde' },
  { id: 'CL-1005', nom: 'FALL Ndèye', telephone: '+221 77 555 55 55', agence: 'Agence Thiès', encours: 900_000, statut: 'actif' },
  { id: 'CL-1006', nom: 'DIOP Ibrahima', telephone: '+221 76 666 66 66', agence: 'Agence Pikine', encours: 0, statut: 'gele' },
];

export const DEMO_PROSPECTS: DemoProspect[] = [
  { id: 'P-1041', nom: 'Awa Diallo', telephone: '+221 77 111 11 11', agence: 'Agence Dakar Centre', statut: 'a_valider', documents: 2 },
  { id: 'P-1042', nom: 'Fatou Ndiaye', telephone: '+221 78 222 22 22', agence: 'Agence Pikine', statut: 'pieces_demandees', documents: 1 },
  { id: 'P-1043', nom: 'Ibrahima Fall', telephone: '+221 76 333 33 33', agence: 'Agence Guédiawaye', statut: 'a_valider', documents: 3 },
  { id: 'P-1044', nom: 'Ousmane Ba', telephone: '+221 70 444 44 44', agence: 'Agence Dakar Centre', statut: 'a_valider', documents: 2 },
];

/** Résout un dossier par son identifiant (client d'abord, puis prospect). */
export function findDossier(id: string): Dossier | null {
  return DEMO_CLIENTS.find(c => c.id === id) ?? DEMO_PROSPECTS.find(p => p.id === id) ?? null;
}
