import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as imports from '../../lib/imports';

import { ImportWizard } from './ImportWizard';

vi.mock('../../lib/imports', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/imports')>()),
  previewClientsImportApi: vi.fn(),
  importClientsApi: vi.fn(),
}));

const preview = {
  columns: ['first_name', 'last_name', 'phone'],
  missingColumns: [],
  totalRows: 3,
  validRows: 1,
  errorRows: 2,
  errors: [
    { row: 3, column: 'phone', message: 'Téléphone invalide : « 12 ».' },
    { row: 4, column: 'last_name', message: 'Colonne requise manquante.' },
  ],
  errorsTruncated: false,
  sample: [],
};

describe('ImportWizard', () => {
  beforeEach(() => {
    vi.mocked(imports.previewClientsImportApi).mockResolvedValue(preview);
    vi.mocked(imports.importClientsApi).mockResolvedValue({
      jobId: 'j1',
      status: 'partiel',
      totalRows: 3,
      validRows: 1,
      errorRows: 2,
      importedRows: 1,
    });
  });

  it('signale les lignes en erreur avant un import partiel', async () => {
    const onImported = vi.fn();
    render(<ImportWizard structureId="s1" onImported={onImported} />);

    const check = screen.getByRole('button', { name: 'Contrôler le fichier' });
    expect(check).toBeDisabled();
    fireEvent.change(screen.getByLabelText('ou coller le contenu'), {
      target: { value: 'first_name;last_name;phone\nA;B;12' },
    });
    fireEvent.click(check);

    expect(await screen.findByText('Téléphone invalide : « 12 ».')).toBeInTheDocument();
    expect(screen.getByText('Colonne requise manquante.')).toBeInTheDocument();
    expect(screen.getByText(/Import partiel/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Importer les 1 lignes valides' }));
    await waitFor(() =>
      expect(imports.importClientsApi).toHaveBeenCalledWith(
        expect.objectContaining({ structureId: 's1' })
      )
    );
    expect(
      await screen.findByText(/1 clients importés sur 3 lignes, 2 lignes en erreur/)
    ).toBeInTheDocument();
    expect(onImported).toHaveBeenCalled();
  });

  it('bloque l’import si une colonne obligatoire manque', async () => {
    vi.mocked(imports.previewClientsImportApi).mockResolvedValue({
      ...preview,
      missingColumns: ['phone'],
      validRows: 0,
      errorRows: 3,
    });
    render(<ImportWizard structureId="s1" onImported={() => undefined} />);
    fireEvent.change(screen.getByLabelText('ou coller le contenu'), {
      target: { value: 'a;b\n1;2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Contrôler le fichier' }));
    expect(await screen.findByText(/Colonnes obligatoires absentes : phone/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importer les 0 lignes valides' })).toBeDisabled();
  });
});
