import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { SearchableSelect } from './SearchableSelect';

const options = [
  { value: 'c1', label: 'Awa Kane · CL-00000038' },
  { value: 'c2', label: 'Fatou Diouf · CL-00000036' },
  { value: 'c3', label: 'Mariama Sall · CL-00000001' },
];

describe('SearchableSelect', () => {
  it('filtre les options selon la saisie et renvoie la valeur choisie', () => {
    const onChange = vi.fn();
    render(<SearchableSelect label="Client" options={options} value="" onChange={onChange} />);
    const input = screen.getByLabelText('Client');
    fireEvent.focus(input);
    expect(screen.getAllByRole('option')).toHaveLength(3);

    fireEvent.change(input, { target: { value: 'fatou' } });
    const matches = screen.getAllByRole('option');
    expect(matches).toHaveLength(1);
    expect(matches[0]).toHaveTextContent('Fatou Diouf');

    fireEvent.mouseDown(matches[0]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target.value).toBe('c2');
  });

  it('recherche aussi par numéro client', () => {
    render(<SearchableSelect label="Client" options={options} value="" onChange={() => {}} />);
    const input = screen.getByLabelText('Client');
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'CL-00000001' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('Mariama Sall');
  });

  it('affiche le libellé de la valeur sélectionnée quand il est fermé', () => {
    render(<SearchableSelect label="Client" options={options} value="c3" onChange={() => {}} />);
    expect(screen.getByLabelText('Client')).toHaveValue('Mariama Sall · CL-00000001');
  });
});
