import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { checkManualEntry } from '../../lib/accounting';

const createManualEntryApi = vi.fn();

vi.mock('../../lib/accounting', async importOriginal => {
  const actual = await importOriginal<typeof import('../../lib/accounting')>();
  return {
    ...actual,
    fetchChart: vi.fn().mockResolvedValue([
      { code: '531000', label: 'Caisse', type: 'actif', class: 5 },
      { code: '471000', label: 'Attente', type: 'actif', class: 4 },
    ]),
    createManualEntryApi: (...args: unknown[]): unknown => createManualEntryApi(...args),
  };
});

import { ManualEntryModal } from './ManualEntryModal';

describe('checkManualEntry', () => {
  it('exige l’équilibre débit = crédit', () => {
    const r = checkManualEntry([
      { accountCode: '531000', debit: 100 },
      { accountCode: '471000', credit: 90 },
    ]);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/déséquilibrée/);
  });
  it('refuse une ligne mixte et accepte une pièce équilibrée', () => {
    expect(
      checkManualEntry([
        { accountCode: 'a', debit: 1, credit: 1 },
        { accountCode: 'b', credit: 1 },
      ]).ok
    ).toBe(false);
    expect(
      checkManualEntry([
        { accountCode: 'a', debit: 50 },
        { accountCode: 'b', credit: 50 },
      ]).ok
    ).toBe(true);
  });
});

describe('ManualEntryModal', () => {
  beforeEach(() => createManualEntryApi.mockReset());

  it('bloque l’enregistrement tant que la pièce est déséquilibrée, puis l’envoie', async () => {
    createManualEntryApi.mockResolvedValue({ id: '1', entryNo: 'EC-1', status: 'brouillon' });
    const onCreated = vi.fn();
    render(<ManualEntryModal open onClose={() => {}} onCreated={onCreated} />);
    await waitFor(() => expect(screen.getAllByRole('option', { name: /531000/ }).length).toBe(2));

    const save = screen.getByRole('button', { name: /Enregistrer le brouillon/ });
    expect(save).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Compte (ligne 1)'), { target: { value: '531000' } });
    fireEvent.change(screen.getByLabelText('Compte (ligne 2)'), { target: { value: '471000' } });
    const debits = screen.getAllByLabelText('Débit');
    const credits = screen.getAllByLabelText('Crédit');
    fireEvent.change(debits[0], { target: { value: '500' } });
    fireEvent.change(credits[1], { target: { value: '400' } });
    expect(save).toBeDisabled();
    expect(screen.getByText(/déséquilibrée/)).toBeInTheDocument();

    fireEvent.change(credits[1], { target: { value: '500' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('EC-1'));
    expect(createManualEntryApi).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [
          { accountCode: '531000', debit: 500, credit: undefined },
          { accountCode: '471000', debit: undefined, credit: 500 },
        ],
      })
    );
  });
});
