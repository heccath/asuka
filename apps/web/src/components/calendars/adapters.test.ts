import { describe, expect, it } from 'vitest';

import type { ApiCreditCalendarItem } from '../../lib/credits';
import type { ApiSavingsCalendarItem } from '../../lib/savings';
import type { ApiTontineCalendarItem } from '../../lib/tontines';

import { toCreditEvents } from './CreditCalendar';
import { toSavingsEvents } from './SavingsCalendar';
import { toTontineEvents } from './TontineCalendar';

// Séparateur de milliers selon l'ICU du runtime (espace fine insécable en fr-FR).
const fr = (v: number): string => v.toLocaleString('fr-FR');

const base: ApiCreditCalendarItem = {
  installmentId: 'i1',
  contractId: 'c1',
  contractNo: 'CT-001',
  clientName: 'Fatou Ndoye',
  dueDate: '2026-12-22',
  total: '51666.67',
  paidAmount: '0',
  remaining: '51666.67',
  status: 'a_venir',
  overdue: false,
};

describe('calendrier crédit', () => {
  it('colore selon le statut et le retard', () => {
    const [aVenir, payee, partielle, enRetard] = toCreditEvents([
      base,
      { ...base, installmentId: 'i2', status: 'payee', remaining: '0' },
      {
        ...base,
        installmentId: 'i3',
        status: 'partielle',
        paidAmount: '47083',
        remaining: '4583.67',
      },
      { ...base, installmentId: 'i4', overdue: true },
    ]);
    expect(aVenir.tone).toBe('neutral');
    expect(payee.tone).toBe('success');
    expect(partielle.tone).toBe('warning');
    expect(enRetard.tone).toBe('danger');
  });

  it('affiche le contrat, le client, le reste et le montant', () => {
    const [ev] = toCreditEvents([
      { ...base, status: 'partielle', paidAmount: '47083', remaining: '4583.67' },
    ]);
    expect(ev.date).toBe('2026-12-22');
    expect(ev.title).toBe('CT-001 · Fatou Ndoye');
    expect(ev.detail).toContain(`reste ${fr(4583.67)} FCFA`);
    expect(ev.amount).toBe(`${fr(51666.67)} FCFA`);
  });
});

describe('calendrier tontine', () => {
  const session: ApiTontineCalendarItem = {
    sessionId: 's1',
    tontineId: 't1',
    tontineName: 'Tontine Médina',
    sessionNo: 2,
    date: '2026-12-22',
    status: 'planifiee',
    contribution: '20000.00',
    potAmount: null,
    members: 2,
    beneficiary: 'Ndoye Fatou',
  };

  it('une session prévue annonce le pot attendu, une session levée le pot versé', () => {
    const [prevue, levee] = toTontineEvents([
      session,
      { ...session, sessionId: 's2', status: 'cloturee', potAmount: '40000.00', sessionNo: 1 },
    ]);
    expect(prevue.amount).toBe(`pot ${fr(40000)} FCFA`);
    expect(prevue.tone).toBe('brand');
    expect(levee.amount).toBe(`pot ${fr(40000)} FCFA`);
    expect(levee.tone).toBe('success');
    expect(prevue.detail).toContain('Ndoye Fatou');
  });

  it('une session sans bénéficiaire le dit', () => {
    const [ev] = toTontineEvents([{ ...session, beneficiary: null }]);
    expect(ev.detail).toContain('non désigné');
  });
});

describe('calendrier épargne', () => {
  const movement: ApiSavingsCalendarItem = {
    transactionId: 'm1',
    accountId: 'a1',
    accountNo: 'EP-00000005',
    clientName: 'Fatou Ndoye',
    productName: 'Épargne libre',
    date: '2026-11-22',
    type: 'depot',
    amount: '100000.00',
    channel: 'guichet',
  };

  it('signe les dépôts et intérêts en plus, les retraits en moins', () => {
    const [depot, retrait, interet, transfert] = toSavingsEvents([
      movement,
      { ...movement, transactionId: 'm2', type: 'retrait', amount: '30000.00' },
      { ...movement, transactionId: 'm3', type: 'interets_crediteurs', amount: '500.00' },
      { ...movement, transactionId: 'm4', type: 'transfert', amount: '1000.00' },
    ]);
    expect(depot.amount).toBe(`+${fr(100000)} FCFA`);
    expect(retrait.amount).toBe(`−${fr(30000)} FCFA`);
    expect(retrait.tone).toBe('warning');
    expect(interet.title).toContain('Intérêts crédités');
    expect(transfert.amount).toBe(`${fr(1000)} FCFA`);
  });

  it('titre par compte et détail par client et produit', () => {
    const [ev] = toSavingsEvents([movement]);
    expect(ev.title).toBe('Dépôt · EP-00000005');
    expect(ev.detail).toBe('Fatou Ndoye · Épargne libre');
  });
});
