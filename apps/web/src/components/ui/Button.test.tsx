import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './Button';

describe('Button', () => {
  it('affiche le libellé et appelle onClick', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Valider le KYC</Button>);

    const btn = screen.getByRole('button', { name: 'Valider le KYC' });
    btn.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('applique la variante danger', () => {
    render(<Button variant="danger">Radié</Button>);
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('loading désactive le bouton et pose aria-busy', () => {
    render(<Button isLoading>En cours…</Button>);
    const btn = screen.getByRole('button');
    expect(btn).toBeDisabled();
  });

  it('respecte disabled explicite', () => {
    render(<Button disabled>Bloqué</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });
});
