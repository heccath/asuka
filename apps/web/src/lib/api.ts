// Client API du back-office (SP2-T3) — URL lue depuis NEXT_PUBLIC_API_URL au
// build (apps/web/.env.local). Défaut : API locale (apps/api, port 4004).
// ⚠️ Préfixe NEXT_PUBLIC_ = public côté navigateur : aucun secret ici.
export const API_URL: string =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ?? 'http://localhost:4004';

/** Fetch typé vers l'API. Jette une erreur avec le statut si la réponse n'est pas 2xx. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  if (!res.ok) {
    throw new Error(`API ${res.status} sur ${path}`);
  }
  return (await res.json()) as T;
}
