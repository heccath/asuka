// Client notifications (back-office) — branchement de /bo/notifications sur
// /api/v1/notifications (notifications.controller.ts, notifications.lire).
import { apiFetch } from './api';

export interface ApiNotification {
  id: string;
  templateId: string | null;
  recipientType: string;
  recipientId: string;
  context: Record<string, unknown>;
  status: string;
  createdAt: string;
}

export async function fetchNotifications(): Promise<ApiNotification[]> {
  const res = await apiFetch<{ notifications: ApiNotification[] }>('/api/v1/notifications');
  return res.notifications;
}

export async function sendNotificationApi(input: {
  templateCode: string;
  recipientType: string;
  recipientId: string;
  context?: Record<string, unknown>;
}): Promise<unknown> {
  return apiFetch('/api/v1/notifications/send', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
