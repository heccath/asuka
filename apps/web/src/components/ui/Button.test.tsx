import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Button } from './Button';

describe('Button', () => {
  it('affiche le libellé et appelle onClick', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Valider le KYC</Button>);

    const btn = screen.getByRole('button', { name: 'Valider le KYC' });
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('applique la variante primaire par défaut', () => {
    render(<Button>Continuer</Button>);
    expect(screen.getByRole('button')).toHaveClass('bg-primary-600');
  });

  it('applique la variante danger', () => {
    render(<Button variant="danger">Radié</Button>);
    expect(screen.getByRole('button')).toHaveClass('bg-danger');
  });

  it('loading désactive le bouton et pose aria-busy', () => {
    render(<Button loading>En cours…</Button>);
    const btn = screen.getByRole('button');
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-busy', 'true');
  });

  it('respecte disabled explicite', () => {
    render(<Button disabled>Bloqué</Button>);
    expect(screen.getByRole('button')).toBeDisabled();
  });
});
