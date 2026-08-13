import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Tabs } from './Tabs';

const tabs = [
  { id: 'infos', label: 'Infos', content: <p>Contenu infos</p> },
  { id: 'documents', label: 'Documents', content: <p>Contenu documents</p> },
];

describe('Tabs', () => {
  it('affiche les onglets et active le premier par défaut', () => {
    render(<Tabs tabs={tabs} ariaLabel="Dossier client" />);
    expect(screen.getByRole('tab', { name: 'Infos' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Documents' })).toHaveAttribute(
      'aria-selected',
      'false'
    );
    expect(screen.getByText('Contenu infos')).toBeInTheDocument();
  });

  it("change d'onglet au clic et appelle onChange", () => {
    const onChange = vi.fn();
    render(<Tabs tabs={tabs} onChange={onChange} ariaLabel="Dossier client" />);

    fireEvent.click(screen.getByRole('tab', { name: 'Documents' }));

    expect(screen.getByText('Contenu documents')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith('documents');
  });

  it('navigue au clavier (ArrowRight)', () => {
    render(<Tabs tabs={tabs} ariaLabel="Dossier client" />);
    const first = screen.getByRole('tab', { name: 'Infos' });
    first.focus();

    fireEvent.keyDown(first, { key: 'ArrowRight' });

    expect(screen.getByRole('tab', { name: 'Documents' })).toHaveFocus();
    expect(screen.getByText('Contenu documents')).toBeInTheDocument();
  });
});
