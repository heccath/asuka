// Client journal d'audit plateforme (migration 0020) — vue trans-tenant du
// super admin. Gate serveur : jeton plateforme.
import { apiFetch } from './api';

export interface PlatformAuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorEmail: string | null;
  tenantCode: string | null;
  terminal: string | null;
  createdAt: string;
}

export async function fetchPlatformAudit(
  tenantCode?: string,
  limit = 100
): Promise<PlatformAuditEntry[]> {
  const query = new URLSearchParams();
  if (tenantCode) query.set('tenantCode', tenantCode);
  query.set('limit', String(limit));
  const res = await apiFetch<{ entries: PlatformAuditEntry[] }>(
    `/api/v1/platform/audit?${query.toString()}`
  );
  return res.entries;
}
