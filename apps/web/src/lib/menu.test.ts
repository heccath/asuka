import { describe, expect, it } from 'vitest';

import { filterMenu, MENU_DEFINITION } from './menu';

describe('filterMenu (SP2-T3)', () => {
  it('affiche toutes les entrées pour un super admin (lire sur tous les modules)', () => {
    const perms = MENU_DEFINITION.map(e => ({ module: e.module, action: 'lire' }));
    const entries = filterMenu(perms).flatMap(g => g.entries);
    expect(entries).toHaveLength(MENU_DEFINITION.length);
  });

  it("filtre les entrées dont le module n'a pas la permission lire", () => {
    const groups = filterMenu([{ module: 'clients', action: 'lire' }]);
    const entries = groups.flatMap(g => g.entries);
    // Un module peut porter plusieurs écrans (Clients, Imports) : on vérifie le module, pas le nombre.
    expect(new Set(entries.map(e => e.module))).toEqual(new Set(['clients']));
  });

  it('ignore les permissions non-lire (creer ne suffit pas)', () => {
    const groups = filterMenu([{ module: 'caisse', action: 'creer' }]);
    expect(groups.flatMap(g => g.entries)).toHaveLength(0);
  });

  it("groupe les entrées par groupe, dans l'ordre de la définition", () => {
    const perms = [
      { module: 'clients', action: 'lire' },
      { module: 'caisse', action: 'lire' },
    ];
    const groups = filterMenu(perms);
    expect(groups.map(g => g.name)).toEqual(['Clients', 'Caisse']);
  });
});
