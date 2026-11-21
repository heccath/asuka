import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as productsLib from '../../lib/products';
import * as rulesLib from '../../lib/rules';

import { ProductVersionsModal } from './ProductVersionsModal';
import { RulesPanel } from './RulesPanel';

const version = (n: number, name: string, reason: string | null) => ({
  productId: 'p1',
  version: n,
  reason,
  createdBy: null,
  createdAt: '2026-11-21T10:00:00.000Z',
  reconstituted: false,
  snapshot: {
    code: 'X',
    name,
    type: 'epargne',
    currencies: ['XOF'],
    status: 'actif',
    parameters: {},
    fees: [],
  },
});

describe('ProductVersionsModal', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('liste les versions et affiche la comparaison', async () => {
    vi.spyOn(productsLib, 'fetchProductVersions').mockResolvedValue([
      version(2, 'Crédit V2', 'Hausse du taux'),
      version(1, 'Crédit', 'Lancement'),
    ]);
    const cmp = vi.spyOn(productsLib, 'fetchProductComparison').mockResolvedValue({
      from: version(1, 'Crédit', null),
      to: version(2, 'Crédit V2', null),
      changes: [
        { path: 'parameters.taux', kind: 'modifie', before: { valeur: 20 }, after: { valeur: 26 } },
        { path: 'fees.assurance', kind: 'ajoute', before: null, after: { value: '1.00' } },
      ],
    });
    render(<ProductVersionsModal open onClose={() => {}} productId="p1" productName="Crédit" />);

    expect(await screen.findByText('Hausse du taux', { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Comparer' }));
    await waitFor(() => expect(cmp).toHaveBeenCalledWith('p1', 1, 2));
    expect(await screen.findByText('Paramètre taux')).toBeInTheDocument();
    expect(screen.getByText('Frais assurance')).toBeInTheDocument();
    expect(screen.getByText('Ajouté')).toBeInTheDocument();
  });
});

describe('RulesPanel', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('affiche les règles réelles et masque les actions sans permission', async () => {
    vi.spyOn(rulesLib, 'fetchRuleCatalog').mockResolvedValue([]);
    vi.spyOn(rulesLib, 'fetchRules').mockResolvedValue([
      {
        id: 'r1',
        key: 'credit.reechelonnements_max',
        label: 'Nombre maximal de rééchelonnements',
        scopeType: 'global',
        scopeId: null,
        value: { max: 2 },
        validFrom: null,
        validTo: null,
        status: 'actif',
        version: 3,
        updatedAt: '2026-11-21T10:00:00.000Z',
      },
    ]);
    render(<RulesPanel isDemo={false} canConfigure={false} products={[]} structures={[]} />);
    expect(await screen.findByText('2 rééchelonnement(s) par contrat')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Historique' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nouvelle règle' })).not.toBeInTheDocument();
  });

  it('en démo : liste fictive en lecture seule, sans appel réseau', () => {
    const spy = vi.spyOn(rulesLib, 'fetchRules');
    render(<RulesPanel isDemo canConfigure products={[]} structures={[]} />);
    expect(screen.getByText(/Données fictives/)).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('conversions de règles', () => {
  it('formulaire ⇄ valeur pour le plafond d’épargne et les paliers', () => {
    const d = rulesLib.valueToDraft('epargne.plafond_retrait', {
      parOperation: 5000,
      journalier: null,
    });
    expect(rulesLib.draftToValue('epargne.plafond_retrait', d)).toEqual({
      parOperation: 5000,
      journalier: null,
    });
    const paliers = rulesLib.draftToValue('credit.seuils_delegation', {
      simple: {},
      rows: [
        { a: '1 000 000', b: 'chef_agence' },
        { a: '', b: 'comite' },
      ],
    });
    expect(paliers).toEqual({
      paliers: [
        { jusqua: 1000000, role: 'chef_agence' },
        { jusqua: null, role: 'comite' },
      ],
    });
    expect(() =>
      rulesLib.draftToValue('caisse.plafond_operation', { simple: { montant: 'abc' }, rows: [] })
    ).toThrow(/nombre invalide/);
  });
});
