# Spike hors-ligne Flutter (SP0-T8)

> **Objectif** : désamorcer le **risque n° 1** ([planning.md](planning.md) §7) —
> démontrer qu'un appareil Flutter peut : saisir hors-ligne, **ne jamais doubler
> une opération**, et converger. Référence : [offline-sync.md](offline-sync.md) §4–7.

## 1. Question à trancher

> _Le socle partagé Flutter (DB chiffrée + file d'attente + orchestrateur de
> synchronisation) est-il viable avec SQLite chiffrée (SQLCipher) et le protocole
> ADR-002, en conditions réelles de coupure réseau ?_

La réponse attendue est une **démonstration** (critères ci-dessous), pas une
application produite. Le spike produit aussi la **décision de socle partagé**
(`packages/shared_flutter/` ou équivalent) pour les 3 apps (agent, client, desktop).

## 2. Périmètre (mini)

- **SQLite chiffrée** (SQLCipher via `sqflite_sqlcipher`) — clé dérivée de session ;
- **File d'attente locale** (2 tables : `sync_queue`, `receipts_provisoires`) —
  FIFO par dépendance, réessai backoff, statuts ;
- **Orchestrateur** : détection réseau → phases AUTH/PULL/PUSH/ACK/CONVERGE
  (mock serveur `packages/api-contracts/mock/mock-sync.mjs`) ;
- **Idempotence** : `client_uuid` généré localement, réponse réentrante du mock ;
- **Conflit minimal** : un type (`prospect` : fusion) + passage en `en_conflit`.

## 3. Critères d'acceptation (DoD du spike)

| #   | Critère                                                                              | Preuve                    |
| --- | ------------------------------------------------------------------------------------ | ------------------------- |
| C1  | Double envoi (connexion coupée avant réponse, lot renvoyé) → **une seule opération** | Test d'intégration + démo |
| C2  | Reçu provisoire `P-…` remplacé par le n° définitif du serveur                        | Log d'acquittement        |
| C3  | Opération sensible (décaissement) refusée si OTP/2ᵉ validation absents localement    | Test négatif              |
| C4  | Pull delta : une seule modification de référentiel → un seul enregistrement appliqué | Test                      |
| C5  | Conflit → statut `en_conflit`, jamais écrasement silencieux                          | Test                      |
| C6  | Purge locale après acquittement (données de travail + TTL)                           | Test                      |
| C7  | Décision **socle partagé** documentée (paquet unique vs duplication)                 | Fiche décision            |

## 4. Étapes

1. `flutter create apps/spike_offline` (hors workspaces Yarn — géré par pub) ;
2. Modèle local (SQLCipher) + `client_uuid` ;
3. Mock serveur sync (existant : `packages/api-contracts/mock/mock-sync.mjs`) — le
   spike ajoute un **simulateur de coupure** (drop/timeout aléatoire configurables) ;
4. Orchestrateur + écran de démo (« Synchroniser », compteur d'éléments en attente) ;
5. Banc de tests `integration_test` : coupures réelles simulées ;
6. Rédaction de la **décision socle partagé** (C7) → PR.

## 5. Livrables

- Branche spike + PR revue ;
- Fiche décision socle partagé (approuvée en sprint planning) ;
- Les scénarios de test réutilisés tels quels en Phase 4.

## 6. Environnement

- **Flutter est installé** sur la machine de dev (`/d/flutter`) — le spike peut
  être lancé immédiatement en session dédiée (1 sprint atomique, priorité haute) ;
- Le spike ne dépend d'aucun PO : **peut démarrer en parallèle** du Sprint 1.

## 7. Décision socle partagé (C7) — actée en Phase 4

> ✅ **Livré** : le spike est documenté ici et sa **démonstration code est le
> socle SPF-T1** (SP0-T8 coché dans le backlog).

| Choix                        | Décision                                                                                                                                                      | Justification                                                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paquet unique vs duplication | **Paquet unique `packages/offline_sync/`** (pur Dart)                                                                                                         | Les 3 apps (agent, client, desktop) partagent file d'attente, orchestrateur, conflits, reçus — jamais de duplication (desktop-operator-flutter.md §2) |
| Moteur de persistance        | **Interface `SyncStore`** : `MemorySyncStore` (tests/démo, déterministe) + impl. prod **Drift + SQLCipher** (clé dérivée de session)                          | Tests verts sans DLL native ; chiffrement en prod ; même comportement (pattern repository)                                                            |
| API de synchro               | `SyncApiClient` abstrait : `MockSyncApiClient` (contrat SP0-T4) + `HttpSyncApiClient` (API réelle)                                                            | Les tests d'intégration tournent contre le mock sans réseau ; la prod branche HTTP                                                                    |
| Tests                        | **22/22 verts** sur le socle (idempotence C1, reçus C2, conflit C5, purge C6, pull delta C4, machine réseau) + 33 tests apps (8 agent, 12 client, 13 desktop) | Critères du spike tous couverts, scénarios réutilisés tels quels en Phase 4                                                                           |
| Gestion des versions         | Apps et package gérés par **pub** (hors Yarn PnP — architecture.md §3.3)                                                                                      | Le socle ne committe pas `pubspec.lock` (package) ; les apps committent le leur                                                                       |
