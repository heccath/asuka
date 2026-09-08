✅ | 07/09 | Buffy (API) | 403 roles.modifier | ✅ | 07/09 | Buffy (API) | 403 parametrage.configurer | ✅ | 07/09 | Buffy (API) | 403 comptabilite.lire (journal+balance) + reporting.lire (kpis) | ✅ | 07/09 | Buffy (API) | 403 caisse.cloturer | ✅ | 07/09 | Buffy (API) | Scan impayé 18j + visite tracée, escalade mobilisation_caution | ✅ | 07/09 | Buffy (API) | Tontine + contribution + levée session 1 cloturee pot 25000 (membres/sessions SQL, BUG-2-003) | ✅ | 07/09 | Buffy (API) | 400 « Un groupe solidaire compte 3 à 20 membres. » | ✅ | 07/09 | Buffy (API) | Groupe 3 membres, 201, règles solidaire | ✅ | 07/09 | Buffy (API) | Cycle complet : éval → vote → décision OTP → contrat CT-…144 + 6 échéances → décaissement exécuté + écriture équilibrée | ✅ | 07/09 | Buffy (API) | Demande 201 soumise, 500k/6 mois | ✅ | 07/09 | Buffy (API) | Client actif après décision KYC + conversion (pièce via SQL, BUG-2-001) | ✅ | 07/09 | Buffy (API) | Prospect créé (201) | ✅ | 07/09 | Buffy (API) | Menu 12 entrées, 35 perms — conforme matrice §10 |# Suivi des tests — recette par profil

> **Ce fichier est le TRACKER d'exécution** : on y enregistre le résultat de
> chaque cas de test, campagne après campagne. Les scénarios détaillés et
> leurs prérequis sont décrits dans
> [`test-profiles.md`](test-profiles.md) (référence `§` ci-dessous).
>
> **Usage** : dupliquer ce fichier par campagne
> (`docs/tracking/campagne-AAAA-MM-JJ.md`), remplir le bloc environnement,
> puis marquer chaque cas au fur et à mesure.

**Codes de statut** : ✅ Passé · ❌ Échoué · 🚫 Bloqué · ⏭️ Non exécuté · 🔁 À rejouer (corrigé)

---

## 1. Campagne

| Champ              | Valeur        |
| ------------------ | ------------- |
| **Campagne n°**    | 1             |
| **Date début**     | ____________  |
| **Date fin**       | ____________  |
| **Testeur(s)**     | ____________  |
| **Commit / build** | ____________  |
| **Statut global**  | ⏭️ En attente |

### Environnement

| Élément           | Valeur attendue                                             | Conforme ? |
| ----------------- | ----------------------------------------------------------- | ---------- |
| API               | `http://localhost:4004` — `/health` → `{"status":"ok"}`     | ☐          |
| Web               | `http://localhost:3004` — page login visible                | ☐          |
| Base              | PostgreSQL `asuka`, migrations à jour (`app_verify_schema`) | ☐          |
| Tenant de recette | `TEST1` créé via `create:operator`                          | ☐          |
| OTP               | Console API affiche `[OTP dev] purpose=... : code`          | ☐          |

---

## 2. Préparation (§2 de test-profiles.md)

| ID      | Cas de test                                                                                     | Résultat attendu                                         | Statut | Date | Testeur | Anomalie |
| ------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------ | ---- | ------- | -------- |
| PREP-01 | Lancer `yarn dev:api` puis `curl /health`                                                       | HTTP 200, `status: ok`                                   | ⏭️     |      |         |          |
| PREP-02 | Lancer `yarn dev:web`                                                                           | Portail 3004 répond                                      | ⏭️     |      |         |          |
| PREP-03 | `create:operator --code TEST1 --name "IMF Recette" --email admin@test.imf --password Test1234!` | Tenant + siège + 9 profils + 3 produits listés en sortie | ⏭️     |      |         |          |
| PREP-04 | Connexion `admin@test.imf` / `Test1234!`                                                        | Jeton reçu, menu back-office complet                     | ⏭️     |      |         |          |
| PREP-05 | Connexion `dg-test1@test.imf` / `Test1234!`                                                     | Jeton reçu (profil dg cloné)                             | ⏭️     |      |         |          |

---

## 3. Tests transverses d'authentification (§14)

| ID      | Cas de test                  | Résultat attendu                                               | Statut | Date | Testeur | Anomalie |
| ------- | ---------------------------- | -------------------------------------------------------------- | ------ | ---- | ------- | -------- |
| AUTH-01 | Login mot de passe faux      | 401 `invalid_credentials`, message « Identifiants invalides. » | ⏭️     |      |         |          |
| AUTH-02 | 5 échecs consécutifs         | 423 `account_locked`, compte verrouillé 15 min                 | ⏭️     |      |         |          |
| AUTH-03 | Login compte désactivé       | 401 `account_inactive` (contrat réel, BUG-1-004)               | ⏭️     |      |         |          |
| AUTH-04 | 11 req/min sur `/auth/login` | 429 (limiteur 10/min)                                          | ⏭️     |      |         |          |
| AUTH-05 | Appel API avec jeton expiré  | 401 `unauthorized` → redirection `/login`                      | ⏭️     |      |         |          |
| AUTH-06 | OTP expiré (> 5 min)         | Refus net, possibilité de redemander                           | ⏭️     |      |         |          |
| AUTH-07 | OTP erroné ×5                | Code invalidé, redemander un nouveau                           | ⏭️     |      |         |          |
| AUTH-08 | Route inconnue               | 404 `{"error":"not_found"}`                                    | ⏭️     |      |         |          |
| AUTH-09 | Endpoint interdit au rôle    | 403 `forbidden` (jamais 500)                                   | ⏭️     |      |         |          |
| AUTH-10 | MFA activé → login           | `{requiresOtp:true, expiresIn:300}` → écran OTP → connexion OK | ⏭️     |      |         |          |
| AUTH-11 | Déconnexion (menu profil)    | Retour `/login`, jeton révoqué (appel suivant → 401)           | ⏭️     |      |         |          |

---

## 4. super_admin — plateforme (§4)

| ID    | Cas de test                                          | Résultat attendu                                                            | Statut | Date | Testeur | Anomalie |
| ----- | ---------------------------------------------------- | --------------------------------------------------------------------------- | ------ | ---- | ------- | -------- |
| PF-01 | Login `recit-pf@test.test`                           | Redirection `/pf`, `me.level = plateforme`                                  | ⏭️     |      |         |          |
| PF-02 | Menu console                                         | Opérateurs, Supervision, Facturation, Support, Notifications — pas de `/bo` | ⏭️     |      |         |          |
| PF-03 | Onboarding d'un opérateur (US-P-01)                  | Tenant `essai` + siège + profils + produits créés                           | ⏭️     |      |         |          |
| PF-04 | Fiche opérateur                                      | KPI d'usage (compteurs), **jamais** de données métier clients               | ⏭️     |      |         |          |
| PF-05 | Facturation de l'opérateur                           | Factures visibles                                                           | ⏭️     |      |         |          |
| PF-06 | Démarrer impersonation                               | Bannière « agir comme » visible, action tracée                              | ⏭️     |      |         |          |
| PF-07 | Terminer impersonation                               | Retour console, session redevient plateforme                                | ⏭️     |      |         |          |
| PF-08 | Négatif : lecture directe des clients d'un opérateur | 403/404 (RLS plateforme)                                                    | ⏭️     |      |         |          |

---

## 5. dg — Directeur général (§5)

| ID    | Cas de test                     | Résultat attendu                                                                                           | Statut | Date       | Testeur    | Anomalie                   |
| ----- | ------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------ | ---------- | ---------- | -------------------------- |
| DG-01 | Login + menu                    | Pilotage, Clients (L), Crédits (L+appro), Caisse (L+clôture), Reporting (L+exp+conf), Équipe (L+conf+appr) | ✅     | 2026-09-07 | Buffy (IA) | —                          |
| DG-02 | Tableau de bord                 | KPI visibles, export OK                                                                                    | ✅     | 2026-09-07 | Buffy (IA) | BUG-3-003                  |
| DG-03 | Approuver une demande de crédit | Décision enregistrée, statut passe à approuvé                                                              | ✅     | 2026-09-07 | Buffy (IA) | BUG-3-001 (fermé)          |
| DG-04 | Clôturer la journée de caisse   | Clôture DG enregistrée, caisse verrouillée                                                                 | ✅     | 2026-09-07 | Buffy (IA) | BUG-3-004                  |
| DG-05 | Export balance / FEC            | Fichier CSV/FEC téléchargé                                                                                 | ✅     | 2026-09-07 | Buffy (IA) | —                          |
| DG-06 | Approuver un utilisateur        | Workflow double validation exécuté                                                                         | ✅     | 2026-09-08 | Buffy (IA) | BUG-3-002 corrigé (rejoué) |
| DG-07 | Négatif : créer un client       | 403 (`clients:creer` absent)                                                                               | ✅     | 2026-09-07 | Buffy (IA) | —                          |
| DG-08 | Négatif : opération de caisse   | 403 (`caisse:executer` absent)                                                                             | ✅     | 2026-09-07 | Buffy (IA) | —                          |
| DG-09 | Négatif : écriture comptable    | 403 (`comptabilite:creer` absent)                                                                          | ✅     | 2026-09-07 | Buffy (IA) | —                          |
| DG-10 | Négatif : évaluer une demande   | 403 (`demandes:evaluer` absent)                                                                            | ✅     | 2026-09-07 | Buffy (IA) | —                          |

---

## 6. risques — Risques & conformité (§6)

| ID    | Cas de test                        | Résultat attendu                                    | Statut | Date | Testeur | Anomalie |
| ----- | ---------------------------------- | --------------------------------------------------- | ------ | ---- | ------- | -------- |
| RQ-01 | Login + menu                       | Tout en lecture + exports clients/crédits/reporting | ⏭️     |      |         |          |
| RQ-02 | Consulter clients et crédits       | Données visibles                                    | ⏭️     |      |         |          |
| RQ-03 | Export liste des crédits           | CSV téléchargé                                      | ⏭️     |      |         |          |
| RQ-04 | Export d'un rapport                | Fichier téléchargé                                  | ⏭️     |      |         |          |
| RQ-05 | Négatif : créer un client          | 403                                                 | ⏭️     |      |         |          |
| RQ-06 | Négatif : approuver une demande    | 403                                                 | ⏭️     |      |         |          |
| RQ-07 | Négatif : clôturer la caisse       | 403                                                 | ⏭️     |      |         |          |
| RQ-08 | Négatif : configurer un produit    | 403                                                 | ⏭️     |      |         |          |
| RQ-09 | UI : aucun bouton d'action visible | Écrans en lecture seule                             | ⏭️     |      |         |          |

---

## 7. comptable (§7)

| ID    | Cas de test                                | Résultat attendu                                                      | Statut | Date | Testeur | Anomalie |
| ----- | ------------------------------------------ | --------------------------------------------------------------------- | ------ | ---- | ------- | -------- |
| CP-01 | Login + menu                               | Comptabilité (L/C/M/exp/conf), Reporting (L/exp), Paramètres (L+conf) | ⏭️     |      |         |          |
| CP-02 | Consulter journaux / balance / grand livre | Données visibles                                                      | ⏭️     |      |         |          |
| CP-03 | Créer une écriture manuelle (OD)           | Écriture créée, équilibrée                                            | ⏭️     |      |         |          |
| CP-04 | Modifier l'écriture                        | Modification enregistrée, audit tracé                                 | ⏭️     |      |         |          |
| CP-05 | Générer le FEC                             | Fichier FEC valide                                                    | ⏭️     |      |         |          |
| CP-06 | Configurer plan comptable / mapping        | Configuration enregistrée                                             | ⏭️     |      |         |          |
| CP-07 | Négatif : approuver une demande            | 403                                                                   | ⏭️     |      |         |          |
| CP-08 | Négatif : ouvrir/encaisser en caisse       | 403                                                                   | ⏭️     |      |         |          |
| CP-09 | Négatif : créer un client                  | 403                                                                   | ⏭️     |      |         |          |
| CP-10 | Négatif : créer un utilisateur             | 403                                                                   | ⏭️     |      |         |          |

---

## 8. caissier (§8)

| ID    | Cas de test                               | Résultat attendu                                                          | Statut | Date | Testeur | Anomalie |
| ----- | ----------------------------------------- | ------------------------------------------------------------------------- | ------ | ---- | ------- | -------- |
| CA-01 | Login + menu                              | Caisse complète ; pas de Comptabilité/Reporting/Recouvrement/Utilisateurs | ⏭️     |      |         |          |
| CA-02 | Ouvrir la caisse du jour (fond de caisse) | Caisse ouverte, opérations déverrouillées                                 | ⏭️     |      |         |          |
| CA-03 | Encaisser un remboursement (espèces)      | Échéance soldée, reçu généré, solde caisse à jour                         | ⏭️     |      |         |          |
| CA-04 | Encaisser un remboursement (mobile money) | Transaction tracée, statut conforme                                       | ⏭️     |      |         |          |
| CA-05 | Dépôt d'épargne au guichet                | Compte épargne crédité                                                    | ⏭️     |      |         |          |
| CA-06 | Retrait d'épargne (solde suffisant)       | Compte débité, reçu                                                       | ⏭️     |      |         |          |
| CA-07 | Retrait d'épargne (solde insuffisant)     | Refus métier explicite (pas de 500)                                       | ⏭️     |      |         |          |
| CA-08 | Transfert caisse ↔ banque                 | Mouvement enregistré des deux côtés                                       | ⏭️     |      |         |          |
| CA-09 | Journal de caisse + export                | Mouvements du jour listés, export OK                                      | ⏭️     |      |         |          |
| CA-10 | Clôturer la caisse (sans écart)           | Clôture enregistrée, caisse verrouillée                                   | ⏭️     |      |         |          |
| CA-11 | Clôturer avec écart non justifié          | Clôture bloquante, écart à justifier                                      | ⏭️     |      |         |          |
| CA-12 | Créer prospect puis client au guichet     | Prospect qualifié en client (KYC minimal)                                 | ⏭️     |      |         |          |
| CA-13 | Négatif : approuver une demande           | 403                                                                       | ⏭️     |      |         |          |
| CA-14 | Négatif : accéder comptabilité/reporting  | 403 + menu absent                                                         | ⏭️     |      |         |          |
| CA-15 | Négatif : gérer utilisateurs              | 403                                                                       | ⏭️     |      |         |          |
| CA-16 | Négatif : caisse d'une autre structure    | 403/404 (scopage structure)                                               | ⏭️     |      |         |          |

---

## 9. comite — Comité de crédit (§9)

| ID    | Cas de test                                    | Résultat attendu                                       | Statut | Date | Testeur | Anomalie |
| ----- | ---------------------------------------------- | ------------------------------------------------------ | ------ | ---- | ------- | -------- |
| CO-01 | Login + menu                                   | Demandes (L+appr), Crédits (L+éval+déc), Reporting (L) | ⏭️     |      |         |          |
| CO-02 | Lister les demandes en attente                 | File d'attente visible                                 | ⏭️     |      |         |          |
| CO-03 | Évaluer une demande (5C)                       | Évaluation versionnée enregistrée                      | ⏭️     |      |         |          |
| CO-04 | Décider (accorder/refuser + motif)             | Décision enregistrée avec motif                        | ⏭️     |      |         |          |
| CO-05 | Approuver (vote comité)                        | Demande approuvée                                      | ⏭️     |      |         |          |
| CO-06 | Négatif : octroyer/décaisser                   | 403 (`credits:octroyer` absent)                        | ⏭️     |      |         |          |
| CO-07 | Négatif : créer un client                      | 403                                                    | ⏭️     |      |         |          |
| CO-08 | Négatif : caisse / comptabilité / utilisateurs | 403                                                    | ⏭️     |      |         |          |

---

## 10. agent — Agent de terrain (§10)

| ID    | Cas de test                               | Résultat attendu                                                                                                          | Statut | Date  | Testeur     | Anomalie                                                                                                                                             |
| ----- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------ | ----- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| AG-01 | Login + menu                              | Périmètre large : prospects/clients complets, crédits (créer→octroyer), groupes, tontines, épargne, caisse (sans clôture) | ✅     | 07/09 | Buffy (API) | Menu 12 entrées, 35 perms — conforme matrice §10                                                                                                     |
| AG-02 | Recruter un prospect                      | Prospect créé                                                                                                             | ✅     | 07/09 | Buffy (API) | Prospect créé (201)                                                                                                                                  |
| AG-03 | Qualifier le prospect en client (KYC)     | Client créé, statut conforme                                                                                              | ✅     | 07/09 | Buffy (API) | Client actif après KYC + conversion (pièce via SQL à l'époque — corrigé BUG-2-001 : désormais 100 % API)                                             |
| AG-04 | Créer une demande de crédit               | Demande liée au client                                                                                                    | ✅     | 07/09 | Buffy (API) | Demande 201 soumise, 500k/6 mois                                                                                                                     |
| AG-05 | Évaluer → décider → octroyer              | Décaissement via caisse, contrat + échéancier générés                                                                     | ✅     | 07/09 | Buffy (API) | Cycle complet: éval→vote→décision OTP→contrat+6 échéances→décaissement exécuté+écriture équilibrée                                                   |
| AG-06 | Former un groupe solidaire (3–20 membres) | Groupe créé, cycle lancé                                                                                                  | ✅     | 07/09 | Buffy (API) | Groupe 3 membres, 201, règles solidaire                                                                                                              |
| AG-07 | Refus groupe < 3 membres                  | Validation métier (MIN_MEMBERS)                                                                                           | ✅     | 07/09 | Buffy (API) | 400 « Un groupe solidaire compte 3 à 20 membres. »                                                                                                   |
| AG-08 | Créer une tontine + exécuter une levée    | Levée enregistrée                                                                                                         | ✅     | 07/09 | Buffy (API) | Tontine+contribution+levée cloturée pot 25000 (membres/sessions SQL à l'époque — corrigé BUG-2-003 : routes API ajoutées, cycle 100 % API revérifié) |
| AG-09 | Action de recouvrement terrain            | Visite/promesse tracée                                                                                                    | ✅     | 07/09 | Buffy (API) | Scan impayé 18j + visite tracée, escalade mobilisation_caution                                                                                       |
| AG-10 | Négatif : clôturer une caisse             | 403 (`caisse:cloturer` absent)                                                                                            | ✅     | 07/09 | Buffy (API) | 403 caisse.cloturer                                                                                                                                  |
| AG-11 | Négatif : comptabilité / reporting        | 403 + menu absent                                                                                                         | ✅     | 07/09 | Buffy (API) | 403 comptabilite.lire + reporting.lire                                                                                                               |
| AG-12 | Négatif : configurer produits/paramètres  | 403                                                                                                                       | ✅     | 07/09 | Buffy (API) | 403 parametrage.configurer                                                                                                                           |
| AG-13 | Négatif : gérer les utilisateurs          | 403                                                                                                                       | ✅     | 07/09 | Buffy (API) | 403 roles.modifier                                                                                                                                   |

---

## 11. recouvrement (§11)

| ID    | Cas de test                             | Résultat attendu                                              | Statut | Date | Testeur | Anomalie |
| ----- | --------------------------------------- | ------------------------------------------------------------- | ------ | ---- | ------- | -------- |
| RC-01 | Login + menu                            | Recouvrement (L/exec/exp), Crédits (L/C/M/exp), Reporting (L) | ⏭️     |      |         |          |
| RC-02 | Lister les impayés                      | Échéances en retard, aging buckets corrects                   | ⏭️     |      |         |          |
| RC-03 | Scoring de recouvrement                 | Statuts sous surveillance / douteuse cohérents avec le retard | ⏭️     |      |         |          |
| RC-04 | Lancer une relance (SMS/notification)   | Relance tracée, notification partie                           | ⏭️     |      |         |          |
| RC-05 | Enregistrer une promesse de paiement    | Action enregistrée                                            | ⏭️     |      |         |          |
| RC-06 | Passer en contentieux                   | Dossier basculé, workflow contentieux démarré                 | ⏭️     |      |         |          |
| RC-07 | Export liste de recouvrement            | Fichier téléchargé                                            | ⏭️     |      |         |          |
| RC-08 | Négatif : approuver/évaluer une demande | 403                                                           | ⏭️     |      |         |          |
| RC-09 | Négatif : ouvrir/clôturer une caisse    | 403                                                           | ⏭️     |      |         |          |
| RC-10 | Négatif : créer un client               | 403                                                           | ⏭️     |      |         |          |

---

## 12. support — plateforme (§12)

| ID     | Cas de test                                              | Résultat attendu                                        | Statut | Date | Testeur | Anomalie |
| ------ | -------------------------------------------------------- | ------------------------------------------------------- | ------ | ---- | ------- | -------- |
| SUP-01 | Login + menu console                                     | Opérateurs, Supervision, Support — lecture seule métier | ⏭️     |      |         |          |
| SUP-02 | Consulter la liste des opérateurs                        | Compteurs d'usage, jamais de données métier             | ⏭️     |      |         |          |
| SUP-03 | Ouvrir une session de support (objet, durée)             | Session créée, accès limité et temporaire               | ⏭️     |      |         |          |
| SUP-04 | Pendant la session : consulter les écrans de l'opérateur | Lecture autorisée, chaque action tracée                 | ⏭️     |      |         |          |
| SUP-05 | Clôturer la session                                      | Accès immédiatement révoqué (appel suivant → refus)     | ⏭️     |      |         |          |
| SUP-06 | Vérifier l'audit_log de la session                       | Toutes les actions tracées avec l'identité support      | ⏭️     |      |         |          |
| SUP-07 | Négatif : toute écriture chez l'opérateur                | 403                                                     | ⏭️     |      |         |          |
| SUP-08 | Négatif : session sans objet / après clôture             | Refus de création                                       | ⏭️     |      |         |          |
| SUP-09 | Négatif : accéder à la facturation                       | 403 (module hors matrice)                               | ⏭️     |      |         |          |

---

## 13. client — portail self-service (§13)

> Entrée `/client/login` (OTP téléphone), **pas** par `/login`.

| ID    | Cas de test                       | Résultat attendu                                                  | Statut | Date | Testeur | Anomalie |
| ----- | --------------------------------- | ----------------------------------------------------------------- | ------ | ---- | ------- | -------- |
| CL-01 | `/client/login` → téléphone → OTP | Code 6 chiffres lu en console API, connexion OK                   | ⏭️     |      |         |          |
| CL-02 | Portefeuille                      | Épargne + crédits + échéances + tontines **du client uniquement** | ⏭️     |      |         |          |
| CL-03 | Simulateur de crédit              | Mensualités/intérêts calculés                                     | ⏭️     |      |         |          |
| CL-04 | Notifications reçues              | Liste visible                                                     | ⏭️     |      |         |          |
| CL-05 | Négatif : OTP expiré              | Refus net, redemande possible                                     | ⏭️     |      |         |          |
| CL-06 | Négatif : téléphone inconnu       | Réponse identique (pas de fuite d'information)                    | ⏭️     |      |         |          |
| CL-07 | Négatif : URL directe `/bo/...`   | Refus (pas de jeton back-office)                                  | ⏭️     |      |         |          |

---

## 14. Registre des anomalies

> Une ligne par anomalie. ID format : `BUG-<campagne>-<n°>`.

| ID        | Date | Profil | Cas de test | Sévérité                                            | Description | Route API / réponse reçue vs attendue | Statut | Correctif (commit) |
| --------- | ---- | ------ | ----------- | --------------------------------------------------- | ----------- | ------------------------------------- | ------ | ------------------ |
| BUG-1-001 |      |        |             | 🔴 Bloquant / 🟠 Majeur / 🟡 Mineur / 🟢 Cosmétique |             |                                       | Ouvert |                    |
|           |      |        |             |                                                     |             |                                       |        |                    |

---

## 15. Synthèse de fin de campagne

| Profil                  | Cas exécutés | ✅  | ❌  | 🚫  | Taux de pass |
| ----------------------- | ------------ | --- | --- | --- | ------------ |
| Préparation (PREP)      |              |     |     |     | %            |
| Auth transversal (AUTH) |              |     |     |     | %            |
| super_admin (PF)        |              |     |     |     | %            |
| dg (DG)                 |              |     |     |     | %            |
| risques (RQ)            |              |     |     |     | %            |
| comptable (CP)          |              |     |     |     | %            |
| caissier (CA)           |              |     |     |     | %            |
| comite (CO)             |              |     |     |     | %            |
| agent (AG)              |              |     |     |     | %            |
| recouvrement (RC)       |              |     |     |     | %            |
| support (SUP)           |              |     |     |     | %            |
| client (CL)             |              |     |     |     | %            |
| **TOTAL**               |              |     |     |     | **%**        |

**Décision de sortie de campagne** : ☐ GO (prochaine étape) · ☐ GO avec réserves (anomalies mineures reportées) · ☐ NO-GO (blocants à corriger puis 🔁 rejouer les cas échoués)

**Commentaires / risques identifiés** :

```
_____________________________________________
_____________________________________________
```
