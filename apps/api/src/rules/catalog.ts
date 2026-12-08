// Catalogue des règles métier (plan de finalisation D7) : pour chaque clé, la
// valeur par défaut (utilisée quand aucune règle active ne s'applique) et un
// validateur qui REFUSE toute valeur mal formée et renvoie la valeur normalisée.
//
// Ajouter une clé = ajouter une entrée ici (type de valeur + défaut + validateur) ;
// aucune migration n'est nécessaire.
import { HttpError } from '../http-errors.js';

export interface CashOperationCeiling {
  /** Montant au-delà duquel une opération de caisse exige la double validation. */
  montant: number;
  devise: string;
}

export interface SavingsWithdrawalCeiling {
  /** Plafond par retrait (null = pas de plafond). */
  parOperation: number | null;
  /** Plafond cumulé par compte et par jour (null = pas de plafond). */
  journalier: number | null;
}

export const ESCALATION_ACTIONS = [
  'sms',
  'appel',
  'lettre',
  'visite',
  'mobilisation_caution',
  'mise_en_demeure',
] as const;
export type EscalationAction = (typeof ESCALATION_ACTIONS)[number];

export interface CollectionsEscalation {
  /** Étapes triées par jour de retard croissant (J+1 … J+30). */
  etapes: { jour: number; action: EscalationAction }[];
}

export interface CreditDelegationThresholds {
  /** Paliers par montant croissant ; le dernier palier n'a pas de borne (jusqua = null). */
  paliers: { jusqua: number | null; role: string }[];
}

export interface CreditReschedulingMax {
  max: number;
}

export interface AmlCashDeclarationThreshold {
  /** Montant à partir duquel une opération de caisse déclenche une alerte LCB-FT
   *  et une déclaration (CONF-LCB01-05, phase 6). Valeur par défaut PLACEHOLDER :
   *  le seuil réel de déclaration des espèces relève de la réglementation BCEAO/
   *  CENTIF (ANA-VAL-1, toujours non trouvée — voir decisions-phase6.md), pas
   *  d'une décision technique. */
  montant: number;
}

export interface BillingSubscriptionFee {
  /** Abonnement plateforme mensuel, hors consommation SMS/e-mail (D10d). */
  montant: number;
}

/** Type de la valeur de chaque clé. */
export interface RuleValues {
  'caisse.plafond_operation': CashOperationCeiling;
  'epargne.plafond_retrait': SavingsWithdrawalCeiling;
  'recouvrement.escalade': CollectionsEscalation;
  'credit.seuils_delegation': CreditDelegationThresholds;
  'credit.reechelonnements_max': CreditReschedulingMax;
  'aml.seuil_declaration_especes': AmlCashDeclarationThreshold;
  'facturation.abonnement_mensuel': BillingSubscriptionFee;
}

export type RuleKey = keyof RuleValues;

export interface RuleDefinition<K extends RuleKey = RuleKey> {
  key: K;
  label: string;
  description: string;
  /** Domaine fonctionnel (regroupement dans l'écran). */
  domain: 'caisse' | 'epargne' | 'recouvrement' | 'credit' | 'aml' | 'facturation';
  /** Portées acceptées pour cette clé. */
  scopes: ('global' | 'produit' | 'agence')[];
  defaultValue: RuleValues[K];
  /** Valide et normalise ; lève HttpError 400 si la valeur est invalide. */
  validate: (raw: unknown) => RuleValues[K];
}

function bad(message: string): never {
  throw new HttpError(message, 400, 'bad_request');
}

function record(raw: unknown, name: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    bad(`${name} : un objet est attendu.`);
  }
  return raw as Record<string, unknown>;
}

function positiveAmount(raw: unknown, name: string): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    bad(`${name} : un montant strictement positif est attendu.`);
  }
  return raw;
}

function optionalAmount(raw: unknown, name: string): number | null {
  if (raw === null || raw === undefined) return null;
  return positiveAmount(raw, name);
}

function rejectUnknown(obj: Record<string, unknown>, allowed: string[], name: string): void {
  const extra = Object.keys(obj).filter(k => !allowed.includes(k));
  if (extra.length > 0) bad(`${name} : champ(s) inconnu(s) : ${extra.join(', ')}.`);
}

const DEFINITIONS: { [K in RuleKey]: RuleDefinition<K> } = {
  'caisse.plafond_operation': {
    key: 'caisse.plafond_operation',
    label: 'Plafond d’opération de caisse',
    description: 'Au-delà de ce montant, une opération de caisse exige la double validation.',
    domain: 'caisse',
    scopes: ['global', 'agence'],
    defaultValue: { montant: 250000, devise: 'XOF' },
    validate: raw => {
      const o = record(raw, 'caisse.plafond_operation');
      rejectUnknown(o, ['montant', 'devise'], 'caisse.plafond_operation');
      const devise = o.devise === undefined ? 'XOF' : o.devise;
      if (typeof devise !== 'string' || !/^[A-Z]{3}$/.test(devise)) {
        bad('caisse.plafond_operation : devise ISO sur 3 lettres majuscules attendue.');
      }
      return { montant: positiveAmount(o.montant, 'montant'), devise };
    },
  },
  'epargne.plafond_retrait': {
    key: 'epargne.plafond_retrait',
    label: 'Plafond de retrait d’épargne',
    description: 'Montant maximal par retrait et/ou par jour et par compte.',
    domain: 'epargne',
    scopes: ['global', 'produit', 'agence'],
    defaultValue: { parOperation: null, journalier: null },
    validate: raw => {
      const o = record(raw, 'epargne.plafond_retrait');
      rejectUnknown(o, ['parOperation', 'journalier'], 'epargne.plafond_retrait');
      const parOperation = optionalAmount(o.parOperation, 'parOperation');
      const journalier = optionalAmount(o.journalier, 'journalier');
      if (parOperation === null && journalier === null) {
        bad(
          'epargne.plafond_retrait : renseignez au moins un plafond (par opération ou journalier).'
        );
      }
      if (parOperation !== null && journalier !== null && parOperation > journalier) {
        bad(
          'epargne.plafond_retrait : le plafond par opération ne peut dépasser le plafond journalier.'
        );
      }
      return { parOperation, journalier };
    },
  },
  'recouvrement.escalade': {
    key: 'recouvrement.escalade',
    label: 'Délais d’escalade de relance',
    description: 'Action de relance à déclencher selon le nombre de jours de retard (J+1 à J+30).',
    domain: 'recouvrement',
    scopes: ['global', 'produit', 'agence'],
    defaultValue: {
      etapes: [
        { jour: 1, action: 'sms' },
        { jour: 3, action: 'appel' },
        { jour: 7, action: 'lettre' },
        { jour: 14, action: 'visite' },
        { jour: 21, action: 'mobilisation_caution' },
        { jour: 30, action: 'mise_en_demeure' },
      ],
    },
    validate: raw => {
      const o = record(raw, 'recouvrement.escalade');
      rejectUnknown(o, ['etapes'], 'recouvrement.escalade');
      if (!Array.isArray(o.etapes) || o.etapes.length === 0) {
        bad('recouvrement.escalade : au moins une étape est requise.');
      }
      const etapes = (o.etapes as unknown[]).map((e, i) => {
        const step = record(e, `étape ${i + 1}`);
        rejectUnknown(step, ['jour', 'action'], `étape ${i + 1}`);
        const jour = step.jour;
        if (typeof jour !== 'number' || !Number.isInteger(jour) || jour < 1 || jour > 30) {
          bad(`étape ${i + 1} : le jour de retard doit être un entier entre 1 et 30.`);
        }
        const action = step.action;
        if (
          typeof action !== 'string' ||
          !(ESCALATION_ACTIONS as readonly string[]).includes(action)
        ) {
          bad(`étape ${i + 1} : action inconnue (${ESCALATION_ACTIONS.join(', ')}).`);
        }
        return { jour, action: action as EscalationAction };
      });
      etapes.sort((a, b) => a.jour - b.jour);
      for (let i = 1; i < etapes.length; i += 1) {
        if (etapes[i].jour === etapes[i - 1].jour) {
          bad(`recouvrement.escalade : le jour J+${etapes[i].jour} est défini deux fois.`);
        }
      }
      return { etapes };
    },
  },
  'credit.seuils_delegation': {
    key: 'credit.seuils_delegation',
    label: 'Seuils de délégation par montant',
    description: 'Rôle habilité à décider un crédit selon son montant (paliers croissants).',
    domain: 'credit',
    scopes: ['global', 'produit', 'agence'],
    defaultValue: {
      paliers: [
        { jusqua: 1000000, role: 'chef_agence' },
        { jusqua: 5000000, role: 'dg' },
        { jusqua: null, role: 'comite' },
      ],
    },
    validate: raw => {
      const o = record(raw, 'credit.seuils_delegation');
      rejectUnknown(o, ['paliers'], 'credit.seuils_delegation');
      if (!Array.isArray(o.paliers) || o.paliers.length === 0) {
        bad('credit.seuils_delegation : au moins un palier est requis.');
      }
      const list = o.paliers as unknown[];
      let previous = 0;
      const paliers = list.map((p, i) => {
        const palier = record(p, `palier ${i + 1}`);
        rejectUnknown(palier, ['jusqua', 'role'], `palier ${i + 1}`);
        const role = typeof palier.role === 'string' ? palier.role.trim() : '';
        if (!role) bad(`palier ${i + 1} : le rôle est requis.`);
        const last = i === list.length - 1;
        if (last) {
          if (palier.jusqua !== null && palier.jusqua !== undefined) {
            bad('credit.seuils_delegation : le dernier palier n’a pas de plafond (jusqua = null).');
          }
          return { jusqua: null, role };
        }
        const jusqua = positiveAmount(palier.jusqua, `palier ${i + 1} (jusqua)`);
        if (jusqua <= previous) {
          bad('credit.seuils_delegation : les plafonds doivent être strictement croissants.');
        }
        previous = jusqua;
        return { jusqua, role };
      });
      return { paliers };
    },
  },
  'credit.reechelonnements_max': {
    key: 'credit.reechelonnements_max',
    label: 'Nombre maximal de rééchelonnements',
    description: 'Nombre de rééchelonnements autorisés par contrat (0 = interdit).',
    domain: 'credit',
    scopes: ['global', 'produit'],
    defaultValue: { max: 1 },
    validate: raw => {
      const o = record(raw, 'credit.reechelonnements_max');
      rejectUnknown(o, ['max'], 'credit.reechelonnements_max');
      const max = o.max;
      if (typeof max !== 'number' || !Number.isInteger(max) || max < 0 || max > 10) {
        bad('credit.reechelonnements_max : un entier entre 0 et 10 est attendu.');
      }
      return { max };
    },
  },
  'aml.seuil_declaration_especes': {
    key: 'aml.seuil_declaration_especes',
    label: 'Seuil de déclaration des opérations en espèces',
    description:
      'Au-delà de ce montant, un encaissement ou décaissement de caisse crée une ' +
      'alerte LCB-FT et une déclaration (CONF-LCB01-05).',
    domain: 'aml',
    scopes: ['global', 'agence'],
    // PLACEHOLDER (voir AmlCashDeclarationThreshold) : seuil réel à confirmer
    // auprès du régulateur, pas une valeur technique.
    defaultValue: { montant: 5_000_000 },
    validate: raw => {
      const o = record(raw, 'aml.seuil_declaration_especes');
      rejectUnknown(o, ['montant'], 'aml.seuil_declaration_especes');
      return { montant: positiveAmount(o.montant, 'montant') };
    },
  },
  'facturation.abonnement_mensuel': {
    key: 'facturation.abonnement_mensuel',
    label: 'Abonnement plateforme mensuel',
    description: 'Montant fixe facturé chaque mois en plus de la consommation SMS/e-mail (D10d).',
    domain: 'facturation',
    scopes: ['global'],
    defaultValue: { montant: 50_000 },
    validate: raw => {
      const o = record(raw, 'facturation.abonnement_mensuel');
      rejectUnknown(o, ['montant'], 'facturation.abonnement_mensuel');
      return { montant: positiveAmount(o.montant, 'montant') };
    },
  },
};

export const RULE_KEYS = Object.keys(DEFINITIONS) as RuleKey[];

export function isRuleKey(key: string): key is RuleKey {
  return key in DEFINITIONS;
}

export function ruleDefinition<K extends RuleKey>(key: K): RuleDefinition<K> {
  return DEFINITIONS[key];
}

/** Définition d'une clé saisie par l'utilisateur ; 400 si la clé est inconnue. */
export function requireRuleDefinition(key: string): RuleDefinition {
  if (!isRuleKey(key)) {
    throw new HttpError(
      `Clé de règle inconnue : ${key}. Clés : ${RULE_KEYS.join(', ')}.`,
      400,
      'bad_request'
    );
  }
  return DEFINITIONS[key] as RuleDefinition;
}

export function listRuleDefinitions(): RuleDefinition[] {
  return RULE_KEYS.map(k => DEFINITIONS[k] as RuleDefinition);
}
