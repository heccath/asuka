export interface AssertTestDatabaseInput {
  env?: Record<string, string | undefined>;
  urls: Record<string, string | undefined>;
}

/** Suites qui purgent (API, E2E) : base *_test, mêmes cibles, pas de bypass hors GitHub Actions. */
export function assertTestDatabase(input: AssertTestDatabaseInput): string | null;

/** Scripts de base : cible explicite, port explicite, jamais 5432 hors GitHub Actions. */
export function requireExplicitDatabase(input: {
  env?: Record<string, string | undefined>;
  url: string | undefined;
  name: string;
}): string;

/** Réinitialisation du schéma : exige RESET_CONFIRM=<nom de la base>. */
export function assertResetConfirmed(input: {
  env?: Record<string, string | undefined>;
  url: string;
  name: string;
}): string;
