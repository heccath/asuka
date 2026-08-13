import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Modal } from './Modal';

describe('Modal', () => {
  it('ne rend rien quand open=false', () => {
    render(
      <Modal open={false} onClose={() => {}} title="Clôture">
        Contenu
      </Modal>
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('affiche le titre et le contenu quand open=true', () => {
    render(
      <Modal open onClose={() => {}} title="Clôture de caisse">
        Comptage
      </Modal>
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Clôture de caisse')).toBeInTheDocument();
    expect(screen.getByText('Comptage')).toBeInTheDocument();
  });

  it('ferme sur la touche Échap', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Titre">
        Contenu
      </Modal>
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ferme via le bouton Fermer', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Titre">
        Contenu
      </Modal>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
