import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { KpiTile, RingChart, TrendChart } from './trend';

describe('TrendChart', () => {
  it('affiche un message au lieu d’une courbe vide sans historique', () => {
    render(
      <TrendChart
        labels={['janv.']}
        series={[{ label: 'A', values: [0], color: 'chart-1' }]}
        ariaLabel="Test"
        hasHistory={false}
      />
    );
    expect(
      screen.getByText('Historique insuffisant pour afficher la tendance.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Test' })).toBeNull();
  });

  it('expose les valeurs mois par mois en texte, pour les lecteurs d’écran', () => {
    render(
      <TrendChart
        labels={['janv.', 'févr.']}
        series={[{ label: 'Décaissements', values: [1000, 2500], color: 'chart-1' }]}
        ariaLabel="Décaissements"
      />
    );
    expect(screen.getByRole('img', { name: 'Décaissements' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '2500 FCFA' })).toBeInTheDocument();
  });
});

describe('KpiTile', () => {
  it('écrit la variation avec son signe et sa direction', () => {
    render(<KpiTile label="Décaissé" value="820 000 FCFA" deltaPct={8.4} />);
    expect(screen.getByText(/\+8,4 %/)).toBeInTheDocument();
    expect(screen.getByText(/▲/)).toBeInTheDocument();
  });

  it('n’affiche pas de variation quand elle est indéfinie', () => {
    render(<KpiTile label="Décaissé" value="0 FCFA" deltaPct={null} />);
    expect(screen.queryByText(/vs mois précédent/)).toBeNull();
  });
});

describe('RingChart', () => {
  it('écrit chaque part avec sa valeur et son pourcentage', () => {
    render(
      <RingChart
        ariaLabel="Répartition"
        centerLabel="total"
        parts={[
          { label: 'Dakar', value: 75, color: 'chart-1' },
          { label: 'Thiès', value: 25, color: 'chart-2' },
        ]}
      />
    );
    expect(screen.getByText('Dakar')).toBeInTheDocument();
    expect(screen.getByText(/75 %/)).toBeInTheDocument();
    expect(screen.getByText(/25 %/)).toBeInTheDocument();
  });
});
