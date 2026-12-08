import { describe, expect, it } from 'vitest';

import { allocateInterestFirst } from './repayment-allocation.js';

describe('allocateInterestFirst', () => {
  it('couvre les intérêts avant le capital sur un paiement partiel (DEC-A13)', () => {
    // Échéance 47 083 F (37 970 capital / 9 113 intérêts) — valeurs de
    // l'anomalie A13 de la recette. Un paiement partiel de 20 000 F doit
    // couvrir d'abord les 9 113 F d'intérêts, puis réduire le capital du
    // reste — jamais une répartition prorata (ancien calcul : 16 130 F de
    // capital / 3 870 F d'intérêts, qui laissait des intérêts impayés tout
    // en annonçant le crédit comme réduit).
    const result = allocateInterestFirst(20_000, { interest: 9_113, fees: 0, principal: 37_970 });
    expect(result.interestPaid).toBe(9_113);
    expect(result.principalPaid).toBe(20_000 - 9_113);
    expect(result.feesPaid).toBe(0);
  });

  it('reproduit exactement l’ancien calcul prorata quand le paiement couvre l’échéance en entier', () => {
    const result = allocateInterestFirst(47_083, { interest: 9_113, fees: 0, principal: 37_970 });
    expect(result.interestPaid).toBe(9_113);
    expect(result.principalPaid).toBe(37_970);
  });

  it('couvre intérêts puis frais avant le capital', () => {
    const result = allocateInterestFirst(12_000, {
      interest: 9_000,
      fees: 2_000,
      principal: 36_000,
    });
    expect(result.interestPaid).toBe(9_000);
    expect(result.feesPaid).toBe(2_000); // frais couverts en entier (12 000 − 9 000 = 3 000 ≥ 2 000)
    expect(result.principalPaid).toBe(1_000); // reste après intérêts + frais
  });

  it('ne couvre même pas tous les intérêts sur un paiement très faible', () => {
    const result = allocateInterestFirst(3_000, { interest: 9_113, fees: 0, principal: 37_970 });
    expect(result.interestPaid).toBe(3_000);
    expect(result.feesPaid).toBe(0);
    expect(result.principalPaid).toBe(0);
  });

  it('plafonne chaque composante au montant réellement dû, jamais au-delà', () => {
    // Paiement supérieur au total dû (ne devrait pas arriver en amont, mais
    // la fonction ne doit jamais renvoyer plus que ce qui est dû).
    const result = allocateInterestFirst(1_000_000, {
      interest: 9_113,
      fees: 0,
      principal: 37_970,
    });
    expect(result.interestPaid).toBe(9_113);
    expect(result.principalPaid).toBe(37_970);
    expect(result.interestPaid + result.feesPaid + result.principalPaid).toBe(9_113 + 37_970);
  });

  it('traite un montant négatif ou non fini comme zéro', () => {
    const result = allocateInterestFirst(-500, { interest: 100, fees: 0, principal: 900 });
    expect(result).toEqual({ interestPaid: 0, feesPaid: 0, principalPaid: 0 });
    const nan = allocateInterestFirst(Number.NaN, { interest: 100, fees: 0, principal: 900 });
    expect(nan).toEqual({ interestPaid: 0, feesPaid: 0, principalPaid: 0 });
  });
});
