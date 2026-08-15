// Client API du back-office (SP2-T3) — URL lue depuis NEXT_PUBLIC_API_URL au
// build (apps/web/.env.local). Défaut : API locale (apps/api, port 4004).
// ⚠️ Préfixe NEXT_PUBLIC_ = public côté navigateur : aucun secret ici.
import { getToken } from './session';

export const API_URL: string =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? 'http://localhost:4004';

/** Erreur d'API — statut HTTP + code métier + message (contrat {error,message}). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly path?: string;

  constructor(status: number, code: string, message: string, path?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.path = path;
  }
}

/** Fetch typé vers l'API. Jette un ApiError si la réponse n'est pas 2xx. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  // Périmètre de consultation (plan-structures-agences.md S3) : la structure
  // sélectionnée dans le header est portée en en-tête X-Structure — le serveur
  // la valide contre app_visible_structures(), sinon 403.
  const scopeStructure =
    typeof window !== 'undefined' ? window.localStorage.getItem('asuka.scope.structure') : null;
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(scopeStructure ? { 'X-Structure': scopeStructure } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) {
    // Reproduit le contrat d'erreur {error, message} (AllExceptionsFilter) ;
    // certains endpoints 400 renvoient {error: '<message>'} (single-key).
    let code = 'error';
    let message = `API ${res.status} sur ${path}`;
    try {
      const body = (await res.json()) as { error?: unknown; message?: unknown };
      if (typeof body.message === 'string' && body.message.length > 0) message = body.message;
      if (typeof body.error === 'string' && body.error.length > 0) code = body.error;
    } catch {
      // corps non JSON (HTML d'erreur proxy, etc.) — message par défaut
    }
    throw new ApiError(res.status, code, message, path);
  }
  return (await res.json()) as T;
}
