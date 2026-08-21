// Client journal d'audit BO (opérateur) — lecture du journal d'un utilisateur.
import { apiFetch } from './api';

export interface UserAuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  terminal: string | null;
  impersonatedBy: string | null;
  createdAt: string;
}

export async function fetchUserAudit(
  userId: string,
  limit = 100
): Promise<UserAuditEntry[]> {
  const query = new URLSearchParams({ limit: String(limit) });
  const res = await apiFetch<{ entries: UserAuditEntry[] }>(
    `/api/v1/audit/user/${userId}?${query.toString()}`
  );
  return res.entries;
}
