// Calcul du TEG (taux effectif global) — méthode actuarielle (DEC-TEG,
// docs/decisions-phase1.md).
//
// L'ancienne formule divisait (intérêts + frais) par le capital puis
// annualisait par une simple règle de trois (12 / durée) : pour un prêt à
// capital dégressif, elle sous-évaluait fortement le coût réel (13 % affiché
// pour un taux nominal de 24 %, anomalie A10 de la recette) parce qu'elle ne
// tient pas compte de la valeur dans le temps de l'argent — exactement ce que
// la notion de TEG est censée capturer.
//
// Méthode retenue : taux périodique qui annule la valeur actuelle nette des
// flux (méthode actuarielle, norme usuelle pour le TEG/TAEG), résolu par
// Newton-Raphson, puis annualisé par composition — PAS par une simple
// multiplication. Les frais prélevés à l'avance (dossier, assurance) sont
// traités comme déduits du capital effectivement reçu (`netDisbursed`), ce
// qui est la convention usuelle quand les frais sont retenus au décaissement.
//
// ⚠️ Non vérifié : le texte réglementaire BCEAO/UMOA définissant le TEG n'a
// pas été retrouvé (voir docs/analyse-erp-microfinance.md §7 et
// docs/decisions-phase1.md, DEC-TEG). Cette méthode est la pratique standard
// (proche du modèle français/CEMAC) mais reste à faire valider par la
// conformité avant toute communication réglementaire du chiffre.

export interface TegScheduleLine {
  /** Montant total dû à l'échéance (capital + intérêts + frais de l'échéance). */
  total: number;
}

/**
 * @param netDisbursed Capital effectivement reçu par le client (capital − frais prélevés
 *   à l'avance). Doit être strictement positif, sinon le TEG n'a pas de sens (0 renvoyé).
 * @param schedule Échéancier (un flux sortant par échéance, périodes régulières).
 * @param periodsPerYear Nombre de périodes par an (12 pour un échéancier mensuel).
 */
export function computeTeg(
  netDisbursed: number,
  schedule: TegScheduleLine[],
  periodsPerYear = 12
): number {
  if (!Number.isFinite(netDisbursed) || netDisbursed <= 0 || schedule.length === 0) return 0;

  let rate = 0.02; // amorce : 2 %/mois, ordre de grandeur usuel en microfinance
  for (let iter = 0; iter < 200; iter++) {
    let npv = -netDisbursed;
    let dnpv = 0;
    for (let t = 1; t <= schedule.length; t++) {
      const cf = schedule[t - 1].total;
      const denom = Math.pow(1 + rate, t);
      npv += cf / denom;
      dnpv -= (t * cf) / Math.pow(1 + rate, t + 1);
    }
    if (dnpv === 0) break;
    const next = rate - npv / dnpv;
    // Newton peut diverger vers un taux ≤ -100 % (actualisation absurde) sur une
    // amorce défavorable : on garde alors le dernier taux fini plutôt que NaN/Infinity.
    if (!Number.isFinite(next) || next <= -0.999) break;
    if (Math.abs(next - rate) < 1e-10) {
      rate = next;
      break;
    }
    rate = next;
  }

  const annualRate = (Math.pow(1 + rate, periodsPerYear) - 1) * 100;
  if (!Number.isFinite(annualRate)) return 0;
  return Math.round((annualRate + Number.EPSILON) * 100) / 100;
}
