// Client prospects/clients (back-office) — branchement de /bo/prospects et
// /bo/clients sur GET /api/v1/prospects et GET /api/v1/clients (kyc.controller,
// prospects.lire / clients.lire).
import { apiFetch } from './api';

export interface ApiKycRow {
  id: string;
  clientNo: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  kycStatus: string | null;
  structureId: string | null;
  structureName: string | null;
  createdAt: string;
}

export async function fetchProspects(): Promise<ApiKycRow[]> {
  const res = await apiFetch<{ prospects: ApiKycRow[] }>('/api/v1/prospects');
  return res.prospects;
}

export async function fetchClients(): Promise<ApiKycRow[]> {
  const res = await apiFetch<{ clients: ApiKycRow[] }>('/api/v1/clients');
  return res.clients;
}

export interface OpenDossierInput {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  zone?: string;
  /** Agence imposée (guichet/agent) — sinon dérivée de la zone, sinon null. */
  structureId?: string;
  /** Canal d'ouverture — défaut : guichet. */
  onboardingChannel?: 'guichet' | 'agent';
}

/** Ouverture de dossier au guichet ou par un agent (clients.creer) —
 *  POST /api/v1/clients : naît prospect, KYC à valider. */
export async function openDossierApi(input: OpenDossierInput): Promise<string> {
  const res = await apiFetch<{ client: { id: string } }>('/api/v1/clients', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.client.id;
}

/** Convertit un prospect qualifié (KYC validé) en client — clients.modifier,
 *  POST /api/v1/clients/:id/convert. */
export async function convertClientApi(clientId: string): Promise<void> {
  await apiFetch(`/api/v1/clients/${clientId}/convert`, { method: 'POST' });
}

export interface UpdateClientInput {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string | null;
  /** Agence de rattachement — null = désaffecter. */
  structureId?: string | null;
}

/** Modifie un dossier (identité, agence) — clients.modifier, PATCH
 *  /api/v1/clients/:id. Champs absents = inchangés. */
export async function updateClientApi(clientId: string, input: UpdateClientInput): Promise<void> {
  await apiFetch(`/api/v1/clients/${clientId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
