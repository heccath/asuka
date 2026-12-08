import { describe, expect, it } from 'vitest';

import { computeTeg } from './teg.js';

/** Échéancier à mensualité constante, capital dégressif — même construction
 *  que simulateCredit (service.ts) pour un prêt sans frais. */
function amortizedSchedule(capital: number, monthlyRate: number, duration: number) {
  const principalShare = Math.round((capital / duration) * 100) / 100;
  let remaining = capital;
  const schedule: { total: number }[] = [];
  for (let n = 1; n <= duration; n++) {
    const interest = Math.round(remaining * monthlyRate * 100) / 100;
    const principal = n === duration ? remaining : principalShare;
    remaining = Math.round((remaining - principal) * 100) / 100;
    schedule.push({ total: Math.round((principal + interest) * 100) / 100 });
  }
  return schedule;
}

describe('computeTeg', () => {
  it('retrouve le taux nominal mensuel composé annuellement, sans frais ni décalage (A10)', () => {
    // 100 000 F, 24 %/an (2 %/mois), 12 mois, aucun frais : le flux de
    // remboursement correspond EXACTEMENT à un prêt amorti au taux mensuel
    // 2 % — le TEG actuariel doit donc retrouver ce taux composé sur l'année,
    // PAS la valeur à moitié sous-évaluée de l'ancienne formule (13 % au lieu
    // de 24 % constatée en recette).
    const schedule = amortizedSchedule(100_000, 0.02, 12);
    const teg = computeTeg(100_000, schedule, 12);
    // (1.02^12 - 1) * 100 ≈ 26.82 % — supérieur au taux nominal (composition
    // mensuelle), et très au-dessus des 13 % que l'ancienne formule donnait.
    expect(teg).toBeCloseTo(26.82, 1);
    expect(teg).toBeGreaterThan(20); // jamais plus la moitié du taux nominal
  });

  it('le TEG augmente avec les frais prélevés à l’avance (capital net plus faible)', () => {
    const schedule = amortizedSchedule(100_000, 0.02, 12);
    const tegSansFrais = computeTeg(100_000, schedule, 12);
    const tegAvecFrais = computeTeg(95_000, schedule, 12); // 5 000 F de frais déduits
    expect(tegAvecFrais).toBeGreaterThan(tegSansFrais);
  });

  it('renvoie 0 sur une entrée dégénérée (capital net nul ou échéancier vide)', () => {
    expect(computeTeg(0, [{ total: 1000 }])).toBe(0);
    expect(computeTeg(100_000, [])).toBe(0);
    expect(computeTeg(-100, [{ total: 1000 }])).toBe(0);
  });

  it('converge aussi pour un prêt in fine (une seule échéance de capital)', () => {
    // 12 échéances d'intérêt seul (2 000 F) + remboursement du capital à la
    // dernière échéance — construction du mode 'infine' de simulateCredit.
    const schedule = Array.from({ length: 12 }, (_, i) => ({
      total: i === 11 ? 100_000 + 2_000 : 2_000,
    }));
    const teg = computeTeg(100_000, schedule, 12);
    expect(teg).toBeCloseTo(26.82, 1);
  });
});
