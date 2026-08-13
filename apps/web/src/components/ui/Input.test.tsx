import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Input } from './Input';

describe('Input', () => {
  it('relie le label au champ (htmlFor/id)', () => {
    render(<Input label="Montant" />);
    expect(screen.getByLabelText('Montant')).toBeInTheDocument();
  });

  it("affiche une erreur avec aria-invalid et role alert reliés", () => {
    render(<Input label="Téléphone" error="Numéro invalide" />);
    const input = screen.getByLabelText('Téléphone');
    const alert = screen.getByRole('alert');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(alert).toHaveTextContent('Numéro invalide');
    expect(input).toHaveAttribute('aria-describedby', alert.id);
  });

  it("affiche le hint quand il n'y a pas d'erreur", () => {
    render(<Input label="Téléphone" hint="Format : +221…" />);
    expect(screen.getByText('Format : +221…')).toBeInTheDocument();
    expect(screen.getByLabelText('Téléphone')).not.toHaveAttribute('aria-invalid');
  });

  it('rend le préfixe et le suffixe', () => {
    render(<Input label="Montant" prefix="FCFA" suffix="min" />);
    expect(screen.getByText('FCFA')).toBeInTheDocument();
    expect(screen.getByText('min')).toBeInTheDocument();
  });
});
