import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { StatCard } from './StatCard';

describe('StatCard', () => {
  it('affiche le label, la valeur et le hint', () => {
    render(<StatCard label="Portefeuille" value="3 650 000 F" hint="ce mois" />);
    expect(screen.getByText('Portefeuille')).toBeInTheDocument();
    expect(screen.getByText('3 650 000 F')).toBeInTheDocument();
    expect(screen.getByText('ce mois')).toBeInTheDocument();
  });

  it('delta positif en vert', () => {
    const { container } = render(
      <StatCard
        label="Épargne"
        value="1 000 F"
        delta={{ value: '4,2 %', direction: 'up', positive: true }}
      />
    );
    const delta = container.querySelector('span.inline-flex');
    expect(delta).toBeInTheDocument();
    expect(delta!.className).toContain('text-success');
  });

  it('delta négatif en rouge', () => {
    const { container } = render(
      <StatCard
        label="PAR"
        value="2,1 %"
        delta={{ value: '-0,3 pt', direction: 'down', positive: false }}
      />
    );
    const delta = container.querySelector('span.inline-flex');
    expect(delta).toBeInTheDocument();
    expect(delta!.className).toContain('text-danger');
  });
});
