# Guide de l'administrateur (DG / super admin)

Ce guide s'adresse aux personnes qui administrent l'opérateur : gestion des
agences, des rôles, des utilisateurs, des produits et des paramètres
métier. Il décrit ce que l'application permet de faire.

## 1. Structures (siège, agences)

- Créer une agence : nom, zone, agence de rattachement (s'il y en a une).
- Fermer une agence exige un motif — elle disparaît de la liste active mais
  reste consultable dans l'historique (aucune suppression physique dans
  cette application : tout est conservé, seulement marqué clos).
- Un chef d'agence ne voit et n'agit que sur **sa propre agence** ; vous
  seul(e) (DG) voyez l'ensemble des agences.

## 2. Utilisateurs et rôles

- **Créer un compte** : email ou téléphone, agence de rattachement, un ou
  plusieurs rôles. Si aucun mot de passe n'est fourni, un lien
  d'invitation est envoyé (valable 7 jours) pour que la personne choisisse
  elle-même son mot de passe.
- **Garde-fou d'élévation** : vous ne pouvez jamais créer de compte, ni
  vous-même attribuer de rôle, qui donne la permission de gérer les rôles
  (`roles.configurer`) à moins de la détenir déjà vous-même. Ce garde-fou
  s'applique quel que soit le rôle visé — y compris si vous créez
  délibérément un rôle personnalisé.
- **Rôles spécialisés, pas hiérarchiques** : un rôle peut donner des
  permissions que vous-même ne détenez pas (par exemple, un chef d'agence
  qui crée un caissier avec les permissions de caisse) — ce n'est pas une
  élévation, c'est le fonctionnement voulu d'une matrice de rôles
  spécialisés plutôt qu'une hiérarchie stricte.
- **Désactivation** : un compte désactivé ne peut plus se connecter ; ses
  actions passées restent dans l'historique.

## 3. Produits

- Chaque produit (crédit, épargne, tontine) a ses propres paramètres :
  montants min/max, durées, taux, frais.
- **Souscription en ligne** : un produit peut être marqué « souscriptible
  en ligne » — il apparaît alors dans le catalogue du portail client
  self-service. Par défaut, un nouveau produit n'est **pas** exposé en
  ligne : c'est un choix explicite à faire pour chaque produit.
- Un changement de paramètre crée une nouvelle version du produit ; les
  contrats déjà émis gardent les paramètres en vigueur au moment de leur
  création (jamais recalculés rétroactivement).

## 4. Règles métier (paramétrage)

Plusieurs seuils sont configurables sans toucher au code : plafond
d'opération de caisse, plafond de retrait d'épargne, seuil de déclaration
des opérations en espèces (anti-blanchiment), nombre maximal de
rééchelonnements. Un seuil peut être défini globalement ou par agence.

## 5. Conformité (BCEAO / RGPD)

- **Gel des avoirs** : un client classé `gel` ne peut plus recevoir d'argent
  (décaissement de crédit, décaissement de caisse, mobile money) — il peut
  en revanche continuer à rembourser (l'argent qui entre n'est jamais
  bloqué).
- **Vigilance renforcée / PPE** : la classification se fait depuis la
  fiche du client (motif obligatoire, toujours tracé). Un dossier classé
  ainsi exige une confirmation explicite de revue renforcée avant toute
  validation KYC.
- **Consentement** : chaque inscription en ligne et chaque demande de
  crédit enregistrent la version de la mention d'information acceptée.
- **Fin de relation et anonymisation** : un client sans aucun produit actif
  voit sa relation marquée comme terminée automatiquement ; 5 ans après,
  ses données d'identification sont anonymisées (sauf s'il est toujours
  sous gel). Ce traitement tourne seul, en arrière-plan.
- **Export des données personnelles** : un client peut demander et
  obtenir, depuis son espace self-service, l'export de toutes les données
  le concernant.

## 6. Paiements mobile money

Un paiement reçu par mobile money (webhook du fournisseur) est appliqué
**une seule fois**, même si le fournisseur notifie deux fois le même
paiement (cas fréquent en cas de coupure réseau côté fournisseur).
Si le contrat visé par le paiement n'est pas identifié ou n'est plus
remboursable (déjà soldé, par exemple), l'argent reste visible comme « en
transit » en attendant un traitement manuel — il n'est jamais perdu.

## 7. Sauvegardes

L'écran **Sauvegardes** donne l'état des sauvegardes de la base (date de la
dernière sauvegarde, rétention). La restauration elle-même est une
opération d'infrastructure, hors de cette interface — voir
[backup-disaster-recovery.md](backup-disaster-recovery.md) pour la
procédure.

## 8. Questions fréquentes

- **« Permission refusée » sur une action d'administration** : vérifiez
  que votre propre compte détient bien la permission correspondante —
  même un DG peut, en théorie, voir son compte limité si sa matrice de
  rôle a été modifiée.
- **Un seuil réglementaire (ex. seuil de déclaration en espèces) semble
  arbitraire** : certains seuils sont volontairement posés comme des
  valeurs provisoires documentées, en attente de confirmation par le
  texte réglementaire de référence — voir les documents `decisions-phaseN.md`
  pour le détail de chaque seuil et son statut.
