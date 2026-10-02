# Décisions RG — Portail client web & matrice RBAC

> **Auteur** : Responsable Général (RG)
> **Date** : 2026-02-17
> **Statut** : **décisif** — ces 5 arbitrages ne sont plus ouverts à la discussion technique
> **Références produit** : [client-journey.md](client-journey.md), [client-portal.md](client-portal.md), [client-lifecycle.md](client-lifecycle.md), [products.md](products.md), [security.md](security.md), [notifications.md](notifications.md), [actors.md](actors.md), [multi-tenant.md](multi-tenant.md), [integrations.md](integrations.md)
> **Références code** : `packages/database/seeds/0010_rbac_roles_metier.sql`, `apps/api/src/auth/otp.ts`, `apps/api/src/client-portal/client-portal.controller.ts`, `packages/database/migrations/0023_client_portal.sql`, `packages/database/migrations/0054_indexes_sans_tenant.sql`, `apps/web/src/app/client/*`

---

## 0. Synthèse — les 5 décisions

| # | Question ouverte | **DÉCISION** | Nature |
| - | ---------------- | ------------ | ------ |
| 1 | Livraison de l'OTP client | **Passerelle SMS réelle, obligatoire** avant toute ouverture à un client. Le canal console est **interdit en production** (garde-fail-fast au démarrage). Un seul moteur de notification pour tous les SMS. | Bloquant fonctionnel |
| 2 | Unicité du téléphone client | **UNIQUE strict** sur `clients.phone` (normalisé E.164, clients actifs). Backfill + rapport de doublons obligatoire. **Aucun numéro partagé** entre deux clients : le partage se règle par la *délégation/mandataire*, pas par un doublon. | Bloquant sécurité |
| 3 | Le client dans le RBAC | **Reste hors RBAC.** Pas de rôle `client`, pas de ligne dans `users`. Isolation par le claim `cid` + fonctions `SECURITY DEFINER`. | Interdiction (non-régression) |
| 4 | Périmètre prioritaire du portail web | **Lire, suivre, déposer une pièce.** P0 = connexion SMS + portefeuille + **suivi de demande**. P1 = échéancier complet + justificatifs. **Pas** de nouvelle souscription ni de paiement en ligne au pilote. | Cadrage du sprint |
| 5 | Granularité des rôles | **Rôles larges (8 rôles métier) x permissions fines (module x action)**, **sans héritage de `super_admin`**. Séparation des tâches : permissions critiques tenues par des rôles distincts, vérifiées par le serveur. | Bloquant sécurité |

**Ordre d'exécution que j'impose** : Q5 et Q2 sont des **failles actives** (un caissier peut supprimer les rôles ; deux clients peuvent partager un téléphone, donc un portefeuille). Q1 est le **bloquant de la demande client**. Q3 est une **interdiction** à protéger par des tests. Q4 cadre le sprint.

## 1. Question 1 — Livraison de l'OTP client

### 1.1 Décision

> **La connexion du client final se fait par SMS, sur une passerelle réelle. Le canal « code visible en console » est un artefact de développement, interdit dès que l'environnement est autre que développement ou test.**

Trois règles, dans cet ordre de priorité :

1. **Un seul moteur d'envoi.** Le SMS de l'OTP client passe par le moteur de notifications existant (`NotificationSender`, canal `sms`, fournisseur `integration_providers.SMS_GW`, secrets chiffrés dans `integration_configs`). Il n'existe **pas** de canal parallèle dédié au client. Conséquence directe : le coût du SMS est imputé à l'agence émettrice, comme l'exige [notifications.md](notifications.md) §7.3.
2. **Garde-fail-fast.** Au démarrage, si le transport SMS n'est pas configuré alors qu'on est en environnement `production` ou recette, **l'API refuse de démarrer**. Ce n'est pas un réglage par défaut, c'est une interdiction : aucun démarrage en production avec un sender `console`. Même traitement pour le sender d'OTP interne (`apps/api/src/auth/otp.ts`).
3. **Un fournisseur au pilote, une architecture déjà multi-fournisseurs.** [integrations.md](integrations.md) §4 impose la bascule automatique et le rapport de livraison : on la respecte, on ne la contorne pas. Le choix du fournisseur (agrégateur local couvrant Sénégal + Côte d'Ivoire) est une **décision d'achat**, pas une décision produit — c'est le seul point que je renvoie au responsable administratif.

Point à acter : le `console.log` actuel du **client** (`client-portal.controller.ts`) n'est même pas le même chemin de code que le `ConsoleOtpSender` interne. Il y a **deux** implémentations de canal distinctes. C'est une divergence à supprimer dans le cadre de cette décision, pas un détail de finition.

### 1.2 Justification métier

- **Le coût n'est pas un argument contre.** Le tarif SMS par défaut déjà paramétré est de l'ordre de quelques dizaines de FCFA par message ; une connexion client = 1 message. Pour un pilote de 500 clients sur 3 mois, la facture est de l'ordre de quelques dizaines de milliers de FCFA. Ce n'est pas un poste de coût à arbitrer, c'est une ligne marginale. Et elle est **déjà nécessaire par ailleurs** : relances J−3 / J−1 jusqu'à J+21 ([client-journey.md](client-journey.md) §10), accusés de dossier, décisions de comité. La passerelle sera financée de toute façon ; la seule question est de savoir si elle dessert aussi le portail client. Réponse : immédiatement.
- **C'est une obligation de licence, pas un confort.** [security.md](security.md) §8.1 acte « OTP SMS sur toutes les actions sensibles ». Une IMF qui ne sait pas envoyer un OTP par SMS à ses clients ne sait pas non plus opérer ses rappels d'échéance — c'est le levier de réduction des impayés le mieux documenté de la microfinance ([notifications.md](notifications.md) §2.1). Le portail client et la qualité de portefeuille sont le même chantier.
- **La demande client est explicite et sans ambiguïté.** « Que le client qui prend les produits puisse se connecter sur le web pour l'instant. » Un client qui ne reçoit pas de code ne se connecte pas. Un journal serveur n'est pas un canal de distribution.
- **Ouvrir un portail financier sur un canal en clair serait une faute.** Les journaux de serveur sont copiés, archivés, projetés en réunion, transmis au support. Un code d'authentification en clair dans un log est une violation de données dès le premier client réel. Ce n'est pas théorique : c'est le fonctionnement normal d'une exploitation.

### 1.3 Risque si on ne fait rien

- **Le portail client reste inutilisable en conditions réelles** : le seul moyen d'y entrer est de lire les logs du serveur. La demande client n'est pas satisfaite, et l'engagement pris devant le client non plus.
- **Si le console reste activé « pour aller vite » jusqu'à la production**, on accumule trois défauts : (a) une fuite d'authentification ; (b) une non-conformité opposable en contrôle (protection des données personnelles — loi n° 2008-12 au Sénégal, loi n° 2013-450 en Côte d'Ivoire) ; (c) l'impossibilité de prouver quel code a été envoyé à quel numéro — exigence d'audit de [security.md](security.md) §3 sur les actions sensibles, dont la connexion est la plus sensible.
- **Coût d'opportunité mal chiffré** : chaque semaine sans passerelle SMS retarde d'autant les relances, donc le recouvrement.
### 1.4 Critère de succès mesurable

| Indicateur | Cible |
| ---------- | ----- |
| Démarrages d'API en `production` sans sender SMS configuré | **0** — le process refuse de démarrer, couvert par un test |
| Occurrences de `[OTP dev]` / `[OTP client dev]` dans les logs d'un environnement recette/pilotage | **0** |
| Connexions client réussies par SMS / demandes | **>= 95 %** (le reste : numéro invalide ou client sans forfait — traitement agence) |
| Délai médian entre « demande de code » et « connexion réussie » | **< 3 minutes** |
| Coût moyen d'une connexion client | **<= 30 FCFA**, imputé par agence (`notification_deliveries.cost`) |
| Lignes de log de notification contenant un code en clair | **0** |

### 1.5 Impacts techniques attendus (non négociables)

- `client-portal.controller.ts` doit appeler le sender injecté, plus `console.log`.
- Un seul sender pour l'OTP interne (`auth/otp.ts`) et l'OTP client : l'OTP client devient un cas d'usage du moteur de notifications.
- Un test doit prouver qu'un démarrage en `production` sans configuration SMS échoue.
- Le web ne doit pas dépendre d'un mode démo de connexion pour être démontré : la page de login ne propose le contournement que si un drapeau de développement est explicitement actif.
## 2. Question 2 — Unicité du téléphone client

### 2.1 Décision

> **`clients.phone` devient UNIQUE, au sens strict, sur les clients actifs. Le téléphone est l'identifiant de connexion du portail client : deux clients ne peuvent pas partager le même numéro.**

Trois volets, indissociables :

1. **Contrainte de base** : index unique partiel sur `clients (phone)`, restreint aux lignes vivantes (`deleted_at IS NULL`) et non nulles. L'unicité est **par opérateur** — l'opérateur étant unique ([multi-tenant.md](multi-tenant.md) §2), la contrainte est globale, ce qui est plus simple et plus sûr. Le précédent existe : la migration `0054` a rebâti les unicités perdues lors du `DROP COLUMN tenant_id CASCADE` de `0052` ; celle sur `clients.phone` n'y figure pas, elle a donc été perdue. Elle est à recréer.
2. **Normalisation obligatoire en amont.** L'unicité n'a de sens que si l'écriture est canonique : **un seul format de stockage, E.164** (`+221771234567`, `+2250712345678`), appliqué au **point d'entrée unique** d'écriture client. Sans cela l'index unique est une illusion : `+221 77 123 45 67`, `221771234567` et `771234567` sont trois chaînes différentes pour un seul être humain — et le `LIMIT 1` actuel de `app_client_find_by_phone` fait alors tomber la connexion sur la mauvaise fiche.
3. **Traitement des numéros réellement partagés.** Le partage de numéro est un fait de terrain (téléphone familial pour plusieurs membres, numéro « de la maison »), pas une hypothèse de produit. Il est traité **hors du modèle d'unicité** :
   - le numéro reste rattaché à **un seul** client ;
   - l'accès pour les autres personnes passe par la **délégation / mandataire**, prévue par [client-portal.md](client-portal.md) §2 (« un membre de la famille ou un mandataire peut être autorisé (tracé ») ;
   - à défaut, l'accès se fait **au guichet**, comme aujourd'hui.

### 2.2 Justification métier

- **C'est une faille de confidentialité, pas une préférence de modèle.** Aujourd'hui `app_client_find_by_phone` fait `LIMIT 1` : deux clients au même numéro, et l'un reçoit le code de l'autre, puis voit le portefeuille de l'autre — encours, échéances, solde d'épargne. C'est une divulgation de données financières entre personnes physiques, **active aujourd'hui** : plus aucun index unique ne subsiste sur `clients.phone`.
- **Le téléphone est le seul identifiant du client dans le portail.** Il n'y a pas de mot de passe client ([client-portal.md](client-portal.md) §2). L'unicité du téléphone **est** l'unicité de l'identité client ; sans elle il n'y a pas d'authentification fiable, seulement une *espérance* d'unicité.
- **Cohérence KYC / LCB-FT.** [security.md](security.md) §5 exige une identification fiable du client. La référence d'identité utilisée pour la connexion doit être celle que l'IMF a KYC-ée : le téléphone. Accepter l'ambiguïté sur cette référence revient à accepter une identification ambiguë.
- **Le partage se traite mieux par la délégation que par le doublon.** Un numéro dupliqué produit exactement le problème ci-dessus. La délégation est **déjà actée** ([client-portal.md](client-portal.md) §2), elle est **tracée** et **révocable**. Le doublon ne donne rien de tout cela.
- **Cela ne ferme pas la porte à l'inclusion.** Un client sans téléphone personnel n'est pas exclu de la relation : il est servi au guichet, comme aujourd'hui. On ne perd aucun client ; on évite de fusionner des identités financières.

### 2.3 Risque si on ne fait rien

- **Fuite de données croisée entre clients** dès le premier numéro partagé. C'est le risque le plus grave du dossier, et il est **non traçable** aujourd'hui (les codes partent en console, donc aucune preuve d'origine).
- **Litiges et impossibilité de prouver une connexion** : en cas de contentieux, on ne peut pas établir à quel client un accès a été ouvert. Le journal d'audit ([security.md](security.md) §3) devient inexploitable.
- **Le pilote devient ingérable** : dès qu'une famille porte deux produits sous le même numéro, l'agence ne sait plus à qui envoyer la relance. La donnée de contact perd sa valeur opérationnelle.
- **Le chantier sera plus coûteux plus tard** : plus on accumule de fiches, plus le backfill est lourd et plus le risque de fusion erronée augmente.

### 2.4 Critère de succès mesurable

| Indicateur | Cible |
| ---------- | ----- |
| Lignes `clients` vivantes avec `phone` dupliqué | **0** (garanti par la contrainte, testé) |
| Part de `clients.phone` stockés au format E.164 | **100 %** (backfill terminé) |
| Fiches dont le téléphone a été corrigé lors du backfill | **comptabilisées dans un rapport signé** (avant / après, motif) |
| Connexions client ayant abouti à un portefeuille hors du sien | **0** (test d'isolation obligatoire : deux clients, deux numéros, aucun croisement) |
| Connexions refusées pour doublon | **0 en fonctionnement nominal** — le cas se traite à la création de la fiche, pas à la connexion |

### 2.5 Impacts techniques attendus

- Migration : backfill E.164 + **rapport de doublons AVANT** de poser l'index unique. On ne pose pas la contrainte sur une base dont on n'a pas inspecté les collisions, sinon la migration échoue en recette — ou pire, on passe en force.
- Suppression du `LIMIT 1` dans `app_client_find_by_phone` : la fonction doit lever une erreur explicite si la résolution renvoie plus d'une ligne. Le `LIMIT 1` est précisément le mécanisme qui masque le défaut ; le supprimer rend la violation visible.
- Point d'entrée unique d'écriture client (`registerProspect` / `updateClient`) : normalisation avant persistance, refus explicite d'un format non conforme.
- Formation des agents de crédit à la règle « un numéro = un client ; sinon délégation ou guichet ».

---

## 3. Question 3 — Le client dans le RBAC

### 3.1 Décision

> **Le client reste hors RBAC. Aucun rôle `client`, aucune ligne dans `users`, aucune permission dans `role_permissions`. L'accès au portail est réglé par le claim `cid` du jeton et par des fonctions `SECURITY DEFINER` qui ne prennent que l'identifiant du client comme paramètre.**

Le modèle reste donc, sans changement :

- **Authentification** : téléphone + OTP (`client_otps`, migration `0023`), pas de mot de passe, pas de session interne.
- **Autorisation** : possession d'un jeton signé portant `cid`. Toute donnée renvoyée est filtrée par `app_client_portfolio(cid)` — la fonction reçoit l'identifiant du client comme argument et **ne lit jamais une liste**. Le client n'a aucun pouvoir de sélection sur les requêtes : il ne peut pas élargir sa propre vue.
- **Périmètre** : routes hors middleware de structure, accès par fonctions `SECURITY DEFINER` uniquement ([multi-tenant.md](multi-tenant.md) §3 — « les routes publiques n'ont pas de structure posée », c'est délibéré).

Ce qui est **explicitement exclu** : un rôle `client` dans `roles`, une permission `clients.lire` portée par un rôle contenant des internes, un compte `users` pour un client final, une page `/bo/*` accessible avec un jeton client.

### 3.2 Justification métier

- **Le RBAC interne répond à une question que le client ne se pose pas.** Il modélise qui fait quoi dans l'organigramme de l'IMF, avec rattachement à une structure ([actors.md](actors.md) §2). Le client n'appartient à aucune structure : ni siège, ni agence, ni point de service. Le faire entrer dans ce modèle reviendrait à inventer un rattachement fictif.
- **Un client n'a pas de périmètre à accorder : son périmètre, c'est lui.** Dès lors qu'un client a une permission au sens RBAC, il faudrait définir ce qu'elle autorise au-delà de « ses propres données » — et toute permission plus large est une faille. La matrice RBAC n'a pas de case à remplir ici.
- **Confondre les deux espaces mixerait les surfaces d'attaque.** Les routes client sont hors du RLS de structure, par conception ; les routes back-office sont dedans. Un client possédant un jeton interne entrerait dans un périmètre où il n'a pas été scopé. C'est exactement le type de raccourci qui a produit la faille RLS corrigée par la migration `0057`.
- **C'est déjà la décision actée.** [actors.md](actors.md) §3.5 : « Le client n'est pas un utilisateur interne : il dispose d'un espace client (web/mobile) aux accès limités ». [client-portal.md](client-portal.md) §7 : « le client voit uniquement ses propres données ». La décision ne fait qu'aligner le code sur un document produit déjà écrit.
- **Volume et coût.** Une IMF de 5 agences, c'est 30 à 60 internes ; la même IMF peut gérer plusieurs milliers de clients. Faire porter à chaque client un enregistrement de rôle, une appartenance à une structure et une session interne, c'est un coût de gestion pour un bénéfice nul.

### 3.3 Risque si on ne fait rien

Le risque n'est pas l'inaction : c'est la **dérive par commodité**. Le risque réel est qu'un jour, pour « uniformiser », quelqu'un crée un rôle `client` dans `role_permissions` et fasse pointer le portail web dessus. Conséquences :

- un client porteur de `clients.lire` dans le RBAC devient, selon le gate serveur, soit bloqué (menu vide — le symptôme déjà observé sur les rôles métier du seed `0010`), soit **autorisé trop largement** si la route oublie de filtrer par `cid` ;
- le RBAC étant en cours de correction (Q5), ajouter un rôle transversal **pendant** la correction multiplie les cas à vérifier par deux.

D'où la formulation de la décision : c'est une **interdiction**, pas une préférence.

### 3.4 Critère de succès mesurable

| Indicateur | Cible |
| ---------- | ----- |
| Rôles dont le `code` contient `client` dans la table `roles` | **0** |
| Lignes dans `users` correspondant à une personne physique cliente | **0** |
| Test d'isolation : un jeton client ne peut pas obtenir la donnée d'un autre client | **obligatoire, vert**, sur **chaque** endpoint `/api/v1/client/*` |
| Test : le jeton client est rejeté sur toute route interne `/api/v1/*` hors `/client/*` | **obligatoire, vert** |
| `docs/actors.md` §7, colonne « Client » | annotée « hors RBAC — isolation par `cid` » |

### 3.5 Impacts techniques attendus

- Deux tests de non-régression à écrire et à garder : accès inter-client sur chaque endpoint du portail, et rejet du jeton client sur les routes internes. Ils protègent la décision dans la durée, pas seulement aujourd'hui.
- La colonne « Client » du tableau `docs/actors.md` §7 doit porter la mention « hors RBAC », faute de quoi un lecteur futur la prendra pour un rôle à créer.

---

## 4. Question 4 — Périmètre prioritaire du portail client web

### 4.1 Décision

> **Tant que les applications mobiles ne sont pas livrées, le portail web couvre deux verbes : *lire* et *suivre*. Il ne dépose pas de dossier, il ne déplace pas d'argent.**

Priorités, dans cet ordre. Cette liste **arrête** le périmètre du sprint : ce qui n'y figure pas n'est pas fait maintenant.

| Rang | Fonction | US | Pourquoi maintenant |
| ---- | -------- | -- | -------------------- |
| **P0** | **Connexion SMS + « Mon portefeuille »** : encours, prochaine échéance, échéances en retard, solde d'épargne. | US-C-10 | C'est la demande client : « se connecter ». Le portefeuille est déjà presque entièrement construit (`/client/portefeuille`) ; il manque l'authentification réelle et une partie des données. |
| **P0** | **Suivi de demande** : mes demandes en cours, leur statut (soumise / en instruction / en évaluation / acceptée ou refusée avec motif), pièces manquantes demandées par l'agence. | US-C-13, volet consultation | C'est **la** question d'un client après un dépôt de dossier : « où en est ma demande ? ». Sans cela il téléphone à l'agence. Lecture seule : aucun risque nouveau. |
| **P0** | **Échéancier complet** : toutes les échéances, passées et à venir, statut payé / en retard. | US-C-10 | Les données existent déjà côté API (`installments`) mais l'écran n'en montre que 5. Correction faible, valeur immédiate. |
| **P1** | **Téléversement de justificatifs** rattachés à une demande. | US-C-14, [client-portal.md](client-portal.md) §8.3 | Décision déjà actée (« justificatifs dématérialisés acceptés »). Économise un déplacement par dossier. Le dépôt **ne vaut pas** validation : le contrôle reste à l'agence. |
| **P1** | **Simulation branchée sur le catalogue produits** (taux, durée, frais, TEG/TAEG), accessible depuis le portail connecté. | US-C-12 | La simulation existe mais est publique et hors produits (taux saisi à la main). Branchée, elle devient un argument commercial — sans créer de dossier. |

**Explicitement hors périmètre du pilote** — ce n'est pas un renoncement, c'est un ordre :

- **Pas de nouvelle demande de crédit en ligne.** US-C-13 est déjà servie par un canal qui fonctionne : l'agent. Ouvrir le dépôt en ligne **avant** d'avoir corrigé le RBAC (Q5) reviendrait à faire saisir par le client une donnée qu'on n'est pas encore en mesure de faire respecter côté agence. Le dépôt de dossier est **le** poste à risque du portail : il crée une entrée non validée dans le pipeline crédit.
- **Pas de paiement en ligne** (remboursement d'échéance, dépôt d'épargne), malgré la décision actée [client-portal.md](client-portal.md) §8.2. Deux raisons : l'agrégateur de paiement n'est pas connecté, et **encaisser de l'argent réel depuis un portail dont l'authentification n'est pas encore testée en conditions réelles** cumule deux risques non maîtrisés. La séquence est : authentification → consultation → dépôt de pièces → paiement. Le paiement reste **confirmé pour la v1**, conditionné à la validation de l'authentification SMS en conditions réelles.
- **Pas de délégation / mandataire, pas de réclamation en ligne, pas de groupe ni tontine dans le portail.** Utiles, mais aucun ne répond à la demande formulée.

### 4.2 Justification métier

- **La demande client porte sur l'accès, pas sur des fonctions nouvelles.** « Que le client qui prend les produits puisse se connecter sur le web **pour l'instant** » : le web est le substitut du mobile, pas un canal à doter de plus de fonctions que le mobile. Le critère de succès est que le client **entre** dans son espace, pas qu'il y fasse tout.
- **Lire et suivre supprime des déplacements sans créer de risque.** Le portefeuille et le suivi de demande sont des lectures : elles ne créent aucune obligation pour l'IMF, n'engagent rien, ne déplacent aucun argent. Le ratio valeur / risque est maximal.
- **Le dépôt de dossier en ligne aujourd'hui serait une erreur de séquence.** Un dossier soumis en ligne arrive dans le pipeline crédit **avant** que le RBAC soit fiable. Tant qu'un chargé de crédit peut voir autre chose que son agence — c'est le constat de l'audit — une saisie massive non scopée aggrave la faille au lieu de la réduire.
- **Le paiement en ligne sans paiement testé n'est pas livrable.** Un encaissement qui échoue laisse un client débité et un crédit non enregistré : c'est le pire des deux mondes pour la confiance. D'où l'ordre authentication → consultation → pièces → paiement.
- **Les fonctions hors périmètre ne sont pas perdues, elles sont ordonnées.** Elles restent dans la v1 ([client-portal.md](client-portal.md) §4 et §8). Elles reviennent au sprint suivant, sur un portail authentifié et testé.

### 4.3 Risque selon l'option retenue

- **Si on ne livre que l'accès (P0 minimal, sans suivi de demande)** : le client se connecte, voit ses chiffres, et appelle quand même l'agence pour savoir où en est son dossier. On a livré un écran, pas une amélioration de service.
- **Si on livre tout en même temps** (connexion SMS + dépôt de dossier + paiement + délégation) sur un RBAC non corrigé et un téléphone non unique : on ajoute au même sprint une saisie massive non scopée et un encaissement réel. C'est le pire scénario, et il est parfaitement plausible — c'est ce que produit un arbitrage « on livre le maximum de fonctions vite ».

### 4.4 Critère de succès mesurable

| Indicateur | Cible |
| ---------- | ----- |
| Connexions abouties (code OTP saisi) / demandes de code, sur 30 jours | **>= 95 %** |
| Clients distincts connectés au portail / clients ayant au moins un contrat actif | **>= 60 %** à 90 jours du pilote |
| Appels à l'agence du type « où en est ma demande ? » | **- 50 %** (mesure avant / après, sur le pilote) |
| Dossiers traités sans déplacement du client grâce au dépôt de justificatifs | **en hausse** (indicateur de suivi du pilote) |
| Fonctions du portail livrées hors de la liste P0/P1 | **0** |

### 4.5 Impacts techniques attendus

- Le suivi de demande suppose une nouvelle fonction `SECURITY DEFINER` (ex. `app_client_applications(cid)`) : même modèle que `app_client_portfolio`, paramètre = `cid`, aucune liste. **Le client ne doit jamais pouvoir passer un autre identifiant.**
- La simulation doit lire les paramètres produit (taux, durée, frais) et non un taux saisi en dur — exigence de transparence [client-portal.md](client-portal.md) §5 (TEG/TAEG affichés).
- Les écrans `demo` du portail (`demoClientPortfolio`, drapeau `asuka_client_demo`) sont un outil de développement : ils ne doivent pas coexister avec le mode réel sur un même environnement sans signalisation visible à l'écran.

---

## 5. Question 5 — Granularité des rôles et matrice cible

### 5.1 Décision

> **Des rôles larges (8 rôles métier) et des permissions fines (module x action), sans aucun héritage de `super_admin`.**
>
> Le TODO du seed `0010` — « remplacer cet héritage par une vraie matrice métier (un caissier ne doit pas voir la comptabilité) » — est levé par la matrice ci-dessous.

Le principe tient en une phrase : **la finesse est dans la permission, pas dans le rôle.** Une IMF de 5 agences a 30 à 60 internes ; elle n'a pas la capacité d'administrer 40 rôles, mais elle a besoin que le caissier n'ait pas `comptabilite.lire`. On règle le premier problème en groupant, le second en découpant les permissions.

### 5.2 Les 8 rôles métier cibles

| Code | Rôle | Périmètre | Rattachement |
| ---- | ---- | -------- | ------------ |
| `dg` | Directeur général | Opérateur entier, transverse | Siège |
| `chef_agence` | Chef d'agence | Son agence et ses points de service | Agence |
| `comptable` | Comptable | Opérateur entier (comptabilité, rapprochement) | Siège |
| `caissier` | Caissier | Son point de service | Agence / point de service |
| `agent` | Chargé de crédit / agent de terrain | Son agence | Agence |
| `agent_groupes` | Agent groupes & tontines | Ses groupes | Agence |
| `recouvrement` | Agent de recouvrement | Son agence | Agence |
| `system` | Support / exploitation technique | Opérateur entier | Siège — **usage supervisé uniquement** |

`super_admin` est conservé comme **racine d'installation** : c'est le compte qui applique migrations et seeds. En exploitation normale il ne doit servir à personne d'autre. Les rôles `dg_cash`, `dg_groups`, `dg_roles`, `dg_structures` sont **supprimés** : ce sont des variantes de `dg` nées de l'ancien modèle multi-opérateurs, sans fonction propre aujourd'hui ([ADR-007](adr/ADR-007.md)).

### 5.3 Matrice cible (module x action)

`OK` = permiso accordé · `partiel` = accordé, borné par le périmètre de structure · `—` = **aucun accès**

| Module | dg | chef_agence | comptable | caissier | agent | agent_groupes | recouvrement |
| ------ | -- | ------------ | --------- | -------- | ----- | -------------- | ------------- |
| Tableau de bord | OK | partiel | OK | OK | partiel | partiel | partiel |
| Prospects | OK | OK | — | — | OK | — | — |
| Clients | OK | OK | partiel | partiel | OK | partiel | partiel |
| Demandes | OK | OK | — | — | OK | — | — |
| Crédits | OK | OK | partiel | partiel | partiel | — | partiel |
| Remboursements | OK | partiel | — | OK | partiel | — | partiel |
| Groupes | OK | OK | — | — | partiel | OK | — |
| Tontines | OK | OK | — | — | partiel | OK | — |
| Épargne | OK | partiel | partiel | OK | partiel | — | — |
| Caisse | OK | partiel | partiel | OK | — | — | — |
| **Comptabilité** | OK | **—** | OK | **—** | **—** | **—** | **—** |
| Reporting | OK | partiel | OK | **—** | — | — | — |
| Paramétrage | OK | partiel | — | — | — | — | — |
| Utilisateurs | OK | partiel | — | — | — | — | — |
| Rôles | OK | — | — | — | — | — | — |

**Les lignes en gras sont la réponse directe au TODO du seed `0010`.** Un caissier n'a **ni** la comptabilité **ni** le reporting : il tient sa caisse, il n'a pas à lire le plan comptable. Un chef d'agence non plus — sa vision consolidée passe par le reporting et le tableau de bord, pas par les écritures.

### 5.4 Les permissions critiques et la séparation des tâches

[actors.md](actors.md) §8.2 pose la règle : personne ne monte, n'approuve et ne décausse un crédit seul. Traduit en permissions distinctes, tenues par des rôles distincts :

| Étape du cycle crédit | Permission | Rôle unique qui la détient |
| -------------------- | ---------- | --------------------------- |
| Monter / instruire le dossier | `credits.creer` | `agent` |
| Évaluer (5 C, capacité, RND) | `credits.evaluer` | `agent` |
| Décider dans la délégation | `credits.decider` | `chef_agence` |
| Octroyer au-delà de la délégation | `credits.octroyer` | `dg` |
| Encaisser / décaisser | `caisse.encaisser` | `caissier` |
| Saisir les écritures | `comptabilite.executer` | `comptable` |

Règle structurelle qui en découle, à écrire **dans le code** et pas seulement dans un document : **un utilisateur ne peut pas cumuler deux permissions de cette liste.** C'est vérifiable ; une phrase dans une note ne l'est pas. Ce contrôle doit être un garde-fou serveur à la création et à la modification d'un compte — le workflow d'approbation existant (migration `0051`, dans `portal/service.ts`) est le bon endroit.

Conséquence à accepter explicitement : un **seul** compte ne peut pas être chef d'agence *et* comptable. Dans une IMF de 5 agences, la direction générale doit donc nommer un comptable distinct du chef d'agence — c'est une décision d'organisation, pas une contrainte technique.

### 5.5 Périmètre : la portée d'un rôle s'arrête à sa structure

Le RBAC donne le **droit** ; le RLS par structure donne la **portée**. Les deux sont obligatoires, dans cet ordre :

- un `agent` de l'agence de Dakar a `clients.lire` — et il ne voit que les clients rattachés à Dakar ([multi-tenant.md](multi-tenant.md) §3) ;
- un `caissier` de Thiès a `caisse.encaisser` — et il n'encaisse que dans sa caisse.

C'est ce qui rend praticable la décision « rôles larges » : un rôle `agent` unique peut servir 20 chargés de crédit dans 4 agences, sans que le périmètre soit un rôle. Le champ `structure_id` fait le travail que 20 rôles ne feraient pas.

`dg`, `comptable` et `system` sont rattachés au **siège** et couvrent l'opérateur entier (`app_visible_structures()` retourne tout le sous-arbre du siège). Les rôles opérationnels sont rattachés à leur agence.

### 5.6 Justification métier

- **Le TODO du seed dit vrai : le caissier voit la comptabilité.** Ce n'est pas seulement un défaut d'héritage, c'est une fuite de responsabilité. Quelqu'un qui peut lire et modifier les écritures peut, en cas de fraude interne, ajuster la trace. La séparation des tâches de [actors.md](actors.md) §8.2 est une exigence d'audit, pas une préférence.
- **Rôles fins = administration impossible.** Une IMF de 5 agences a 30 à 60 internes. Une matrice à 30 rôles demande 30 décisions à prendre, à tenir à jour, à faire valider ([actors.md](actors.md) §9.3 : les rôles sensibles sont validés par le siège). Personne ne la maintiendra. Une matrice à 8 rôles se lit en une page.
- **Rôles larges + permissions fines règlent les deux problèmes à la fois.** Le caissier est un rôle unique et compréhensible — il n'a simplement pas la permission `comptabilite.lire`.
- **L'héritage de `super_admin` est le vrai défaut, pas le découpage.** Tant que les rôles métier héritent des 62 permissions de la racine, toute matrice écrite en aval est inopérante : les permissions s'ajoutent, elles ne se retirent pas. Supprimer `parent_id` est **préalable** à toute matrice.
- **La granularité apparente n'est pas une gouvernance.** `dg_cash`, `dg_groups`, `dg_roles`, `dg_structures` sont des variantes de `dg` héritées de l'ancien modèle plateforme. Elles n'ont pas de fonction propre et leur présence fait croire à une gouvernance plus fine qu'elle n'est pas.

### 5.7 Risque si on ne fait rien

- **Séparation des tâches inopérante.** Aujourd'hui un caissier peut supprimer un rôle (constat de l'audit), donc réécrire ses propres permissions, donc s'accorder `comptabilite.lire`. La chaîne complète est exploitable en quelques minutes avec le compte le plus banal.
- **Audit impossible.** Sans matrice stable, on ne peut pas produire la liste des accès effectifs d'un collaborateur — exigence de [security.md](security.md) §3 et de tout contrôle LCB-FT.
- **Perte de scopage.** Tant que les rôles sont surjoués, le RLS par structure ([multi-tenant.md](multi-tenant.md) §3) ne protège plus rien : il filtre qui voit quelles lignes, mais si tous les rôles voient tous les modules, la restriction devient cosmétique.
- **Le portail client ne peut pas être ouvert en sécurité.** Ouvrir un espace financier sans RBAC fiable, c'est exposer les données clients à l'ensemble du personnel.

### 5.8 Critère de succès mesurable

| Indicateur | Cible |
| ---------- | ----- |
| Rôles métier ayant `parent_id` non nul (héritage) | **0** |
| Rôles métier possédant `comptabilite.*` | `comptable` et `dg` uniquement |
| Rôle `caissier` possédant `comptabilite.*` ou `reporting.*` | **0** — assertion de test obligatoire |
| Un compte portant `caissier` qui appelle `DELETE /api/v1/roles/:id` | **403** |
| Un compte portant `caissier` qui appelle `GET /api/v1/reporting` | **403** |
| Un compte portant deux permissions de la liste 5.4 | **refusé à la création** — garde-fou serveur testé |
| Rôles `dg_cash` / `dg_groups` / `dg_roles` / `dg_structures` | **supprimés** |
| Menu de chaque rôle | **non vide** — le symptôme observé sur les rôles du seed `0010` ne doit plus exister |

### 5.9 Impacts techniques attendus

- Nouveau seed `0012_rbac_matrice_metier.sql`, **idempotent** : il supprime `parent_id` sur les rôles métier, crée les rôles manquants (`recouvrement`), supprime les variantes `dg_*`, et insère la matrice 5.3. Réécrire le seed `0010` est à éviter : il est déjà appliqué sur des bases existantes ; on corrige par l'avant, comme le précédent du seed `0009`.
- Le seed doit être rejouable sans casser une installation existante (cf. les avertissements du seed `0009` sur les rôles créés par l'ancienne fonction d'onboarding).
- Le `UPDATE roles SET parent_id = racine` du seed `0010` doit disparaître du chemin d'installation : tant qu'il existe, il annule la matrice.
- Le garde-fou de séparation des tâches se pose dans le service de création/modification d'utilisateur (`portal/service.ts`), à côté du workflow d'approbation `0051`, et non dans le contrôleur web.

---

## 6. Ce que je demande à l'équipe technique, dans l'ordre

1. **Q5** — seed de matrice métier : plus d'héritage, 8 rôles, séparations des tâches vérifiées par test. *Faille active.*
2. **Q2** — unicité du téléphone : rapport de doublons, backfill E.164, index unique partiel, suppression du `LIMIT 1`. *Faille active.*
3. **Q1** — passerelle SMS + garde-fail-fast + un seul moteur d'envoi. *Débloque la demande client.*
4. **Q3** — tests de non-régression du portail client (isolation entre clients, rejet du jeton client côté back-office). *Protège la décision.*
5. **Q4** — suivi de demande, échéancier complet, puis justificatifs et simulation branchée sur le catalogue. *Cadrage du sprint.*

Points à mettre à jour en parallèle, pour que la documentation cesse de contredire les décisions :

- `docs/actors.md` §7 — colonne « Client » annotée « hors RBAC — isolation par `cid` » ; matrice des modules rendue conforme à 5.3.
- `docs/test-tracking.md` — le cas CL-01 lit le code en console : à remplacer par la procédure SMS réelle.
- `docs/recette-pilote.md` — la mention « l'OTP SMS est simulé » n'est plus acceptable en recette.
- `packages/database/seeds/0010_rbac_roles_metier.sql` — le TODO produit est levé : il est remplacé par ce document et le seed `0012`.

---

## 7. Ce qui est tranché, et qu'il ne faut pas rouvrir

Ces cinq points sont arbitrés. Toute proposition de les ré-discuter doit arriver avec un **fait nouveau** — coût, contrainte réglementaire, contrainte technique nouvelle — et non avec une préférence d'organisation. C'est la condition pour que la plateforme avance : les documents produit sont déjà très précis sur l'intention ([client-portal.md](client-portal.md), [actors.md](actors.md), [security.md](security.md)), le code doit s'y conformer, pas l'inverse.

**En une phrase par question :**

1. **OTP** — SMS obligatoire, console interdite hors développement ; un seul moteur d'envoi.
2. **Téléphone** — unique, normalisé, sans doublon ; le numéro partagé se règle par délégation, pas par un doublon.
3. **Client dans le RBAC** — non ; isolation par `cid`, interdiction de créer un rôle client.
4. **Portail web** — lire et suivre au pilote ; pas de dossier en ligne, pas de paiement en ligne.
5. **Rôles** — 8 rôles larges, permissions fines, zéro héritage, séparation des tâches vérifiée par le code.
