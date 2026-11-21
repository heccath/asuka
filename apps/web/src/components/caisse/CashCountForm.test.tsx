import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { buildClosureMinutes, countTotal, discrepancyLabel } from '../../lib/cash';

import { CashCountForm } from './CashCountForm';

function Harness() {
  const [counts, setCounts] = useState<Record<number, string>>({});
  return <CashCountForm counts={counts} onChange={setCounts} />;
}

describe('CashCountForm', () => {
  it('recalcule le total compté par coupure', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Quantité de coupures de 10000 FCFA'), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText('Quantité de coupures de 500 FCFA'), {
      target: { value: '4' },
    });
    expect(screen.getByText(/32\s000 FCFA/)).toBeInTheDocument();
  });
});

describe('lib/cash — comptage et PV', () => {
  it('ignore les quantités invalides', () => {
    expect(countTotal({ 5000: '2', 1000: '-1', 500: 'x', 100: '1.5' })).toBe(10000);
  });
  it('qualifie l’écart', () => {
    expect(discrepancyLabel(0)).toBe('Aucun écart');
    expect(discrepancyLabel(10)).toBe('Excédent de caisse');
    expect(discrepancyLabel(-10)).toBe('Déficit de caisse');
  });
  it('produit un procès-verbal avec justification', () => {
    const pv = buildClosureMinutes(
      {
        id: '1',
        registerId: 'r',
        registerName: 'Caisse A',
        closureDate: '2026-11-21',
        journalNo: 1,
        theoreticalBalance: 5000,
        countedBalance: 6500,
        discrepancy: 1500,
        status: 'validee',
        pvNo: 'PV-000001',
        createdBy: null,
        validatedBy: null,
        discrepancyType: 'excedent',
        procedureStatus: 'regularisee',
        justification: 'Versement non saisi',
      },
      [{ denomination: 5000, quantity: 1, amount: 5000 }]
    );
    expect(pv).toContain('PV-000001');
    expect(pv).toContain('Excédent de caisse');
    expect(pv).toContain('Versement non saisi');
  });
});
