// Client intégrations (back-office) — /api/v1/integrations/* (integrations.controller.ts).
// Lecture : parametrage.lire ; configuration, test, activation, suspension :
// parametrage.configurer. Les secrets ne reviennent JAMAIS de l'API : seul
// `hasCredentials` indique qu'ils existent.
import { apiFetch } from './api';

export type IntegrationEnvironment = 'sandbox' | 'production';
export type IntegrationStatus = 'configured' | 'tested' | 'active' | 'suspended';

export interface ApiProvider {
  id: string;
  code: string;
  name: string;
  category: string;
  isAggregator: boolean;
}

export interface ApiIntegration {
  id: string;
  provider: { code: string; name: string; category: string; isAggregator: boolean };
  environment: IntegrationEnvironment;
  status: IntegrationStatus;
  merchantCode: string | null;
  sandboxValidatedAt: string | null;
  activatedAt: string | null;
  thresholds: Record<string, unknown>;
  fees: Record<string, unknown>;
  hasCredentials: boolean;
}

export async function fetchProviders(): Promise<ApiProvider[]> {
  const res = await apiFetch<{ providers: ApiProvider[] }>('/api/v1/integrations/providers');
  return res.providers;
}

export async function fetchIntegrations(): Promise<ApiIntegration[]> {
  const res = await apiFetch<{ integrations: ApiIntegration[] }>('/api/v1/integrations');
  return res.integrations;
}

export async function configureIntegrationApi(input: {
  providerCode: string;
  environment?: IntegrationEnvironment;
  credentials: Record<string, string>;
  merchantCode?: string;
}): Promise<ApiIntegration> {
  const res = await apiFetch<{ integration: ApiIntegration }>('/api/v1/integrations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.integration;
}

async function action(id: string, verb: 'test' | 'activate' | 'suspend'): Promise<ApiIntegration> {
  const res = await apiFetch<{ integration: ApiIntegration }>(
    `/api/v1/integrations/${encodeURIComponent(id)}/${verb}`,
    { method: 'POST' }
  );
  return res.integration;
}

export const testIntegrationApi = (id: string): Promise<ApiIntegration> => action(id, 'test');
export const activateIntegrationApi = (id: string): Promise<ApiIntegration> =>
  action(id, 'activate');
export const suspendIntegrationApi = (id: string): Promise<ApiIntegration> => action(id, 'suspend');
