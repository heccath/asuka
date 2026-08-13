import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Badge, StatusBadge } from './Badge';

describe('Badge', () => {
  it('affiche le libellé (jamais la couleur seule)', () => {
    render(<Badge tone="success">Actif</Badge>);
    expect(screen.getByText('Actif')).toBeInTheDocument();
  });

  it('applique les classes du tone success', () => {
    const { container } = render(<Badge tone="success">Actif</Badge>);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.className).toContain('bg-success-bg');
    expect(badge.className).toContain('text-success');
  });

  it('applique le tone danger', () => {
    const { container } = render(<Badge tone="danger">Douteux</Badge>);
    const badge = container.firstElementChild as HTMLElement;
    expect(badge.className).toContain('bg-danger-bg');
    expect(badge.className).toContain('text-danger');
  });

  it("StatusBadge affiche le label avec l'icône de statut", () => {
    render(<StatusBadge tone="danger" label="Douteux" />);
    expect(screen.getByText('Douteux')).toBeInTheDocument();
    const icon = document.querySelector('svg[aria-hidden="true"]');
    expect(icon).not.toBeNull();
  });
});
