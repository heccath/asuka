// Non-régression de la garde « base de test dédiée » (scripts/assert-test-database.mjs).
// Chaque cas rejoue un contournement relevé par les audits adverses :
//   v1 : URL sans port (défaut 5432), ?port= qui surcharge, CI truthy, hôte distant,
//        nom sans _test, DATABASE_URL et APP_DATABASE_URL divergents ;
//   v2 : scripts de base sans contrôle d'hôte ni de surcharge, CI=true exporté
//        dans un shell (bypass réservé à GitHub Actions), db:reset sans confirmation.
import { describe, expect, it } from 'vitest';

import {
  assertResetConfirmed,
  assertTestDatabase,
  requireExplicitDatabase,
} from '../../../../scripts/assert-test-database.mjs';

const OK_URLS = {
  DATABASE_URL: 'postgres://postgres:secret@localhost:5433/asuka_test',
  APP_DATABASE_URL: 'postgres://asuka_app:secret@localhost:5433/asuka_test',
};
const GH = { CI: 'true', GITHUB_ACTIONS: 'true' };

describe('garde des suites qui purgent (assertTestDatabase)', () => {
  it('accepte une base *_test locale, port explicite hors 5432', () => {
    expect(assertTestDatabase({ env: {}, urls: OK_URLS })).toBe('asuka_test');
  });

  it('refuse la base de recette asuka', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: {
          DATABASE_URL: 'postgres://postgres:s@localhost:5433/asuka',
          APP_DATABASE_URL: 'postgres://asuka_app:s@localhost:5433/asuka',
        },
      })
    ).toThrow(/asuka/);
  });

  it('refuse le port 5432 explicite', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: {
          DATABASE_URL: 'postgres://postgres:s@localhost:5432/asuka_test',
          APP_DATABASE_URL: 'postgres://asuka_app:s@localhost:5432/asuka_test',
        },
      })
    ).toThrow(/5432/);
  });

  it('refuse une URL sans port (défaut 5432)', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: {
          DATABASE_URL: 'postgres://postgres:s@localhost/asuka_test',
          APP_DATABASE_URL: 'postgres://asuka_app:s@localhost/asuka_test',
        },
      })
    ).toThrow(/port explicite/);
  });

  it('refuse le paramètre de requête ?port= qui surcharge la cible', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: {
          DATABASE_URL: 'postgres://postgres:s@localhost:5433/asuka_test?port=5432',
          APP_DATABASE_URL: OK_URLS.APP_DATABASE_URL,
        },
      })
    ).toThrow(/port/);
  });

  it('refuse un hôte distant, même avec un nom *_test', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: {
          DATABASE_URL: 'postgres://postgres:s@db.exemple.test:5433/asuka_test',
          APP_DATABASE_URL: 'postgres://asuka_app:s@db.exemple.test:5433/asuka_test',
        },
      })
    ).toThrow(/non local/);
  });

  it('refuse PGPORT/PGHOST définis dans l’environnement', () => {
    expect(() => assertTestDatabase({ env: { PGPORT: '5432' }, urls: OK_URLS })).toThrow(/PGPORT/);
    expect(() => assertTestDatabase({ env: { PGHOST: 'autre' }, urls: OK_URLS })).toThrow(/PGHOST/);
  });

  it('refuse des bases différentes entre DATABASE_URL et APP_DATABASE_URL', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: {
          DATABASE_URL: 'postgres://postgres:s@localhost:5433/asuka_test',
          APP_DATABASE_URL: 'postgres://asuka_app:s@localhost:5433/autre_test',
        },
      })
    ).toThrow(/bases différentes/);
  });

  it('refuse une URL absente', () => {
    expect(() =>
      assertTestDatabase({
        env: {},
        urls: { DATABASE_URL: undefined, APP_DATABASE_URL: OK_URLS.APP_DATABASE_URL },
      })
    ).toThrow(/absent/);
  });

  it('CI=true seul ne désactive rien : le bypass exige GITHUB_ACTIONS=true', () => {
    expect(() => assertTestDatabase({ env: { CI: 'true' }, urls: {} })).toThrow(/absent/);
    expect(() =>
      assertTestDatabase({
        env: { CI: 'true' },
        urls: {
          DATABASE_URL: 'postgres://postgres:s@localhost:5432/asuka',
          APP_DATABASE_URL: 'postgres://asuka_app:s@localhost:5432/asuka',
        },
      })
    ).toThrow(/5432/);
  });

  it('bypass uniquement sous GitHub Actions', () => {
    expect(assertTestDatabase({ env: GH, urls: {} })).toBeNull();
    expect(() =>
      assertTestDatabase({ env: { CI: '0', GITHUB_ACTIONS: 'true' }, urls: {} })
    ).toThrow(/absent/);
  });
});

describe('garde des scripts de base (requireExplicitDatabase)', () => {
  it('accepte une cible locale explicite, y compris la recette en dev', () => {
    expect(
      requireExplicitDatabase({
        env: {},
        url: 'postgres://u:p@localhost:5433/asuka',
        name: 'DATABASE_URL',
      })
    ).toBe('postgres://u:p@localhost:5433/asuka');
  });

  it('refuse l’absence de cible, sans repli', () => {
    expect(() =>
      requireExplicitDatabase({ env: {}, url: undefined, name: 'DATABASE_URL' })
    ).toThrow(/requis|absent/);
  });

  it('refuse le port 5432 hors GitHub Actions, accepte sous GitHub Actions', () => {
    const url = 'postgres://u:p@localhost:5432/asuka';
    expect(() => requireExplicitDatabase({ env: {}, url, name: 'DATABASE_URL' })).toThrow(/5432/);
    expect(() =>
      requireExplicitDatabase({ env: { CI: 'true' }, url, name: 'DATABASE_URL' })
    ).toThrow(/5432/);
    expect(requireExplicitDatabase({ env: GH, url, name: 'DATABASE_URL' })).toBe(url);
  });

  it('refuse les surcharges ?port= et ?host= (ce que pg applique réellement)', () => {
    expect(() =>
      requireExplicitDatabase({
        env: {},
        url: 'postgres://u:p@localhost:5433/asuka?port=5432',
        name: 'DATABASE_URL',
      })
    ).toThrow(/port/);
    expect(() =>
      requireExplicitDatabase({
        env: {},
        url: 'postgres://u:p@localhost:5433/asuka?host=evil.example.com',
        name: 'DATABASE_URL',
      })
    ).toThrow(/host/);
  });

  it('refuse un hôte distant', () => {
    expect(() =>
      requireExplicitDatabase({
        env: {},
        url: 'postgres://u:p@evil.example.com:5433/asuka',
        name: 'DATABASE_URL',
      })
    ).toThrow(/non local/);
    expect(() =>
      requireExplicitDatabase({
        env: {},
        url: 'postgres://u:p@10.0.0.5:5433/asuka',
        name: 'DATABASE_URL',
      })
    ).toThrow(/non local/);
  });
});

describe('réinitialisation du schéma (assertResetConfirmed)', () => {
  const url = 'postgres://u:p@localhost:5433/asuka';

  it('refuse sans RESET_CONFIRM', () => {
    expect(() => assertResetConfirmed({ env: {}, url, name: 'DATABASE_URL' })).toThrow(
      /RESET_CONFIRM=asuka/
    );
  });

  it('refuse une confirmation qui ne nomme pas la bonne base', () => {
    expect(() =>
      assertResetConfirmed({ env: { RESET_CONFIRM: 'asuka_test' }, url, name: 'DATABASE_URL' })
    ).toThrow(/RESET_CONFIRM=asuka/);
  });

  it('accepte la confirmation qui nomme la base visée', () => {
    expect(
      assertResetConfirmed({ env: { RESET_CONFIRM: 'asuka' }, url, name: 'DATABASE_URL' })
    ).toBe('asuka');
  });

  it('refuse un reset sur le port 5432 même confirmé', () => {
    expect(() =>
      assertResetConfirmed({
        env: { RESET_CONFIRM: 'asuka' },
        url: 'postgres://u:p@localhost:5432/asuka',
        name: 'DATABASE_URL',
      })
    ).toThrow(/5432/);
  });
});
