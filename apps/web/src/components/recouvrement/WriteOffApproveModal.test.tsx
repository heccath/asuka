import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as litigation from '../../lib/litigation';

import { WriteOffApproveModal } from './WriteOffApproveModal';

vi.mock('../../lib/litigation', () => ({
  fetchWriteOffApprovers: vi.fn(),
  sendWriteOffOtpApi: vi.fn(),
  approveWriteOffApi: vi.fn(),
}));

const writeOff = {
  id: 'w1',
  contractId: 'c1',
  contractNo: 'CR-0001',
  amount: '120000',
  status: 'proposee' as const,
  reason: 'insolvable',
  offBalanceSince: null,
  postWriteoffRecovered: '0',
  createdAt: '2026-01-01',
};

describe('WriteOffApproveModal', () => {
  beforeEach(() => {
    vi.mocked(litigation.fetchWriteOffApprovers).mockResolvedValue([
      { id: 'u2', name: 'Fatou Diop' },
    ]);
    vi.mocked(litigation.sendWriteOffOtpApi).mockResolvedValue({ expiresIn: 300 });
    vi.mocked(litigation.approveWriteOffApi).mockResolvedValue({});
  });

  it('exige un second approbateur et un code avant de valider', async () => {
    const onDone = vi.fn();
    render(<WriteOffApproveModal writeOff={writeOff} onClose={() => undefined} onDone={onDone} />);
    const validate = screen.getByRole('button', { name: 'Valider la radiation' });
    expect(validate).toBeDisabled();

    await screen.findByRole('option', { name: 'Fatou Diop' });
    fireEvent.change(screen.getByLabelText('Second approbateur'), { target: { value: 'u2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Envoyer le code' }));
    await waitFor(() => expect(litigation.sendWriteOffOtpApi).toHaveBeenCalledWith('w1', 'u2'));

    fireEvent.change(screen.getByLabelText('Code reçu par le second approbateur'), {
      target: { value: '123456' },
    });
    expect(validate).toBeEnabled();
    fireEvent.click(validate);
    await waitFor(() =>
      expect(litigation.approveWriteOffApi).toHaveBeenCalledWith('w1', {
        secondApprover: 'u2',
        otpCode: '123456',
      })
    );
    expect(onDone).toHaveBeenCalled();
  });

  it('affiche le refus du serveur', async () => {
    const { ApiError } = await import('../../lib/api');
    vi.mocked(litigation.approveWriteOffApi).mockRejectedValue(
      new ApiError(400, 'otp_invalid', 'Code incorrect.', '/x')
    );
    render(
      <WriteOffApproveModal
        writeOff={writeOff}
        onClose={() => undefined}
        onDone={() => undefined}
      />
    );
    await screen.findByRole('option', { name: 'Fatou Diop' });
    fireEvent.change(screen.getByLabelText('Second approbateur'), { target: { value: 'u2' } });
    fireEvent.change(screen.getByLabelText('Code reçu par le second approbateur'), {
      target: { value: '0000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Valider la radiation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Code incorrect.');
  });
});
