// Erreur métier avec statut HTTP — consommée par le filtre d'exceptions global
// (apps/api/src/common/filters/all-exceptions.filter.ts : `e.status` → statut,
// `e.code` → clé d'erreur, même contrat que l'ancien errorHandler Express).
// Évite que les erreurs d'entrée (404, 400, 409…) remontent en 500.
export class HttpError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}
