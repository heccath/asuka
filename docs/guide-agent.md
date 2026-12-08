# Guide de l'agent de terrain

Ce guide s'adresse aux agents (agence, guichet, terrain) qui utilisent
l'application mobile agent ou le back-office web au quotidien : inscription
de prospects, dossiers de crédit, encaissements, recouvrement. Il décrit ce
que l'application permet de faire, pas comment elle est construite.

## 1. Se connecter

- **Back-office web** : identifiant (email ou téléphone) + mot de passe sur
  la page de connexion. Si un code de vérification (OTP) est demandé, il est
  envoyé par SMS au numéro enregistré sur votre compte.
- **Mobile agent** : même identifiant/mot de passe. L'application fonctionne
  aussi **sans réseau** — voir §6.

Si votre compte est désactivé ou en attente d'approbation, contactez votre
responsable (DG ou chef d'agence) : seule une personne habilitée peut
activer un compte.

## 2. Inscrire un prospect

1. Renseignez nom, téléphone et zone. Le téléphone doit inclure l'indicatif
   (ex. `+221 77 123 45 67`) — un numéro mal saisi est refusé immédiatement
   plutôt que stocké sous une forme inutilisable.
2. Ajoutez les pièces justificatives (carte d'identité, justificatif de
   revenus...). Une pièce dont le type de fichier n'est pas une image
   (JPEG/PNG) ou un PDF, ou qui dépasse 5 Mo, est refusée au dépôt.
3. Le dossier reste au statut **« à valider »** jusqu'à décision d'un agent
   habilité (vous-même ou un collègue avec la permission requise) : voir
   §3.

## 3. Valider un dossier KYC

Depuis la fiche du prospect, trois décisions possibles :

- **Valider** : exige une pièce d'identité à jour (non expirée) et aucune
  mesure de gel des avoirs en cours. Si le client est classé **vigilance
  renforcée** ou **PPE** (personne politiquement exposée), une confirmation
  explicite que vous avez vérifié l'origine des fonds et le bénéficiaire
  effectif est demandée avant de pouvoir valider.
- **Pièces demandées** : le dossier reste ouvert, en attente de nouvelles
  pièces.
- **Refuser** : un motif est obligatoire — il reste consultable dans
  l'historique du dossier.

## 4. Monter un dossier de crédit

1. **Simulation** : montant et durée donnent un échéancier indicatif, le
   taux effectif global (TEG/TAEG) et le coût total — toujours indicatif,
   la décision finale reste humaine.
2. **Dépôt de la demande** : exige un client dont le KYC est validé et la
   pièce d'identité à jour. Une demande déjà en cours sur le **même
   produit** pour ce client est refusée (pas de doublon).
3. **Évaluation** : revenus, charges, capacité de remboursement (RND) et
   appréciation des « 5 C » (caractère, capacité, capital, garantie,
   conditions).
4. **Vote et décision** : un comité vote, puis la décision finale exige
   **deux personnes distinctes** (celle qui décide et celle qui approuve,
   avec un code de vérification envoyé à la seconde personne) — jamais une
   seule personne ne peut à la fois évaluer, décider et approuver le même
   dossier.
5. **Octroi et décaissement** : le contrat et l'échéancier sont générés à
   l'octroi ; le décaissement guichet exige que la caisse dispose
   réellement des fonds, et un code de vérification envoyé au demandeur.

Le client reçoit un SMS ou un e-mail (selon sa préférence, réglable depuis
sa fiche) à la décision et au décaissement.

## 5. Recouvrement

- La file des impayés (**Recouvrement**) liste les échéances en retard,
  triées par ancienneté.
- Chaque relance (appel, visite, lettre, SMS) est enregistrée avec son
  résultat (promesse de paiement, impayé confirmé, injoignable, refus).
- Le plan d'escalade avance automatiquement d'une étape à la suivante selon
  le type de relance déjà effectué.

## 6. Travailler hors ligne (mobile agent)

Sans réseau, vous pouvez toujours :

- créer un prospect ;
- enregistrer un encaissement (échéance, épargne, tontine) — un reçu
  **provisoire** (`P-...`) est délivré immédiatement ;
- enregistrer une relance de recouvrement.

À la reprise du réseau, la synchronisation est automatique : chaque
opération est appliquée **une seule fois** même si l'appareil la renvoie
plusieurs fois (coupure réseau pendant l'envoi), et le reçu provisoire est
remplacé par le reçu définitif (`R-...`). Si une opération ne peut pas être
appliquée automatiquement (cas ambigu — par exemple un dépôt d'épargne sans
compte identifié), elle apparaît comme **rejetée** : contactez le
back-office pour une saisie manuelle, l'opération n'est jamais perdue
silencieusement.

## 7. Questions fréquentes

- **« Permission refusée »** : votre rôle ne couvre pas cette action.
  Demandez à votre responsable d'ajuster vos rôles si c'est nécessaire à
  votre poste.
- **« Élévation de privilège refusée »** (création de compte) : vous ne
  pouvez attribuer à un nouveau compte un rôle qui donne plus de pouvoir
  sur les rôles eux-mêmes que vous n'en avez vous-même. Un rôle qui ne
  touche pas à la gestion des rôles reste assignable normalement.
- **Code de vérification expiré** : redemandez-en un, il n'est valable que
  quelques minutes.
