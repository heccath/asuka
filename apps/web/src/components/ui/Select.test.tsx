import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Select } from './Select';

const options = [
  { value: 'cni', label: 'CNI' },
  { value: 'passeport', label: 'Passeport' },
];

describe('Select', () => {
  it('affiche le label et les options', () => {
    render(<Select label="Pièce d'identité" options={options} />);
    expect(screen.getByLabelText("Pièce d'identité")).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Passeport' })).toBeInTheDocument();
  });

  it('affiche le placeholder en option cachée vide', () => {
    const { container } = render(<Select options={options} placeholder="Choisir…" />);
    const ph = container.querySelector('option[value=""]') as HTMLOptionElement;
    expect(ph).not.toBeNull();
    expect(ph.hidden).toBe(true);
    expect(ph.textContent).toBe('Choisir…');
  });

  it("gère l'erreur (aria-invalid + role alert)", () => {
    render(<Select label="Pièce" options={options} error="Pièce requise" />);
    expect(screen.getByLabelText('Pièce')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Pièce requise');
  });
});
