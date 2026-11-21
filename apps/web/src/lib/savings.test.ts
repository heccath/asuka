// Client épargne : routes appelées et corps envoyés.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiFetch = vi.fn();
vi.mock('./api', () => ({
  apiFetch: (...args: unknown[]): unknown => apiFetch(...args),
}));

import {
  blockSavingsApi,
  depositSavingsApi,
  fetchSavingsAccounts,
  openSavingsAccountApi,
  withdrawSavingsApi,
} from './savings';

describe('client épargne', () => {
  beforeEach(() => apiFetch.mockReset());

  it('liste les comptes, clôturés compris', async () => {
    apiFetch.mockResolvedValue({ accounts: [] });
    await fetchSavingsAccounts();
    expect(apiFetch).toHaveBeenCalledWith('/api/v1/savings/accounts?status=tous');
  });

  it('ouvre un compte avec dépôt initial', async () => {
    apiFetch.mockResolvedValue({ account: { id: 'a', accountNo: 'EP-1' } });
    const res = await openSavingsAccountApi({
      clientId: 'c',
      productId: 'p',
      initialDeposit: 10000,
    });
    expect(res.accountNo).toBe('EP-1');
    const [path, init] = apiFetch.mock.calls[0] as [string, { body: string }];
    expect(path).toBe('/api/v1/savings/accounts');
    expect(JSON.parse(init.body)).toMatchObject({ clientId: 'c', initialDeposit: 10000 });
  });

  it('dépose et retire en transmettant la caisse', async () => {
    apiFetch.mockResolvedValue({
      deposit: { id: 'd', status: 'execute' },
      transaction: { id: 't' },
    });
    await depositSavingsApi('a', 5000, 'guichet', 'r1');
    await withdrawSavingsApi('a', 2000, 'guichet', 'r1');
    expect(apiFetch.mock.calls[0][0]).toBe('/api/v1/savings/deposit');
    expect(JSON.parse((apiFetch.mock.calls[1][1] as { body: string }).body)).toMatchObject({
      amount: 2000,
      registerId: 'r1',
    });
  });

  it('bloque un montant avec son motif', async () => {
    apiFetch.mockResolvedValue({ account: { blockedAmount: 1000 } });
    await blockSavingsApi('a', 1000, 'Garantie');
    expect(apiFetch.mock.calls[0][0]).toBe('/api/v1/savings/accounts/a/block');
  });
});
