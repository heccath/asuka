# Sauvegarde & reprise après sinistre (DRP)

## 1. Objectif & périmètre

Ce document définit la **stratégie de sauvegarde** et le **plan de reprise
après sinistre (DRP)** de la plateforme asuka. Pour une IMF, la perte de
données (clients, contrats, caisse, comptabilité) est une catastrophe
**réglementaire et financière** : ce plan vise à garantir la **récupération
des données** (RPO) et la **reprise du service** (RTO) en cas d'incident.

Périmètre couvert :

- **Actifs à protéger** : PostgreSQL (source de vérité), Redis (file, verrous,
  compteurs de numérotation), objets stockés (pièces KYC, reçus), configs et
  secrets ;
- **Sauvegardes** : fréquences, rétention, chiffrement, stockage hors site ;
- **PRA / PCA** : scénarios, procédures, rôles, tests ;
- **Récupération** : restauration PostgreSQL/Redis, reprise de la numérotation,
  cohérence hors-ligne.

> Déjà acté : sauvegardes chiffrées, tests de restauration, **PRA et PCA**
> ([security.md](security.md) §6). Ce document détaille leur mise en œuvre.

## 2. Actifs & exigences

| Actif                   | Rôle                                                              | Criticité | RPO cible       | RTO cible |
| ----------------------- | ----------------------------------------------------------------- | --------- | --------------- | --------- |
| **PostgreSQL**          | Source de vérité (clients, contrats, caisse, comptabilité, audit) | Critique  | ≤ 15 min (PITR) | ≤ 4 h     |
| **Objets stockés (S3)** | Pièces KYC, contrats signés, reçus                                | Critique  | ≤ 24 h          | ≤ 4 h     |
| **Redis**               | File de synchro, verrous, compteurs de reçus                      | Élevée    | AOF ≥ 1 s       | ≤ 1 h     |
| **Configs & secrets**   | `docker-compose.prod.yml`, `.env`, clés                           | Critique  | ≤ 24 h          | ≤ 1 h     |
| **Environnements**      | Bases de dev/staging (non critiques)                              | Basse     | ≤ 7 j           | —         |

> **RPO (Recovery Point Objective)** : perte de données maximale acceptable.
> **RTO (Recovery Time Objective)** : délai maximal de retour en service.
> Les cibles ci-dessus sont les **objectifs v1** ; à confirmer au sprint 0 avec
> le contrat de service de l'opérateur (voir [Monitoring & SLA](monitoring-sla.md)).

## 3. Sauvegardes PostgreSQL

### 3.1 Stratégie (WAL archiving + PITR)

La solution recommandée est le **Point-In-Time Recovery (PITR)** : sauvegardes
de base + archivage continu des journaux de transactions (WAL). Elle permet de
restaurer à **n'importe quel instant** (RPO ≤ 15 min).

| Élément                  | Fréquence                | Rétention | Détail                                         |
| ------------------------ | ------------------------ | --------- | ---------------------------------------------- |
| `pg_basebackup` (base)   | Toutes les 24 h          | 14 jours  | Sauvegarde complète chiffrée (hors site)       |
| **WAL** (archivage)      | Continu (chaque segment) | 14 jours  | Permet le PITR ; livré au stockage objet       |
| Dump logique (`pg_dump`) | Hebdomadaire             | 3 mois    | Export portable (SYSCOHADA, migration, audits) |

> ⚠️ Le PITR exige **aussi** l'archivage continu des WAL : `archive_mode = on`
> et `archive_command` (envoi des segments vers le stockage objet) doivent être
> configurés sur le service `db` — sans quoi une base seule ne permet pas de
> restaurer à un instant arbitraire. L'exemple ci-dessous couvre la base ; le
> service `db` doit ajouter dans sa commande :
>
> ```
> postgres -c archive_mode=on \
>   -c archive_command='pgbackrest archive-push %p'   # ou borg/rclone vers l'objet
> ```

**Mise en œuvre (docker-compose.prod.yml — à ajouter) :**

```yaml
# Service dédié de sauvegarde (même réseau que db)
backup:
  image: postgres:16-alpine
  entrypoint: ['/bin/sh', '-c']
  command:
    - |
      while true; do
        pg_basebackup -h db -U asuka -D /backup/base_$(date +%F) -Ft -z \
          && borg create /repo::base_$(date +%F) /backup/base_$(date +%F)
        sleep 86400   # quotidien
      done
  volumes:
    - backup_repo:/repo # volume chiffré hors site (répliqué)
  networks: [app-network]
```

- **Chiffrement au repos** : le dépôt de sauvegarde est chiffré (ex. `borg` avec
  clé hors site, ou chiffrement côté stockage objet) — exigence
  [security.md](security.md) §6 ;
- **Hors site** : une copie est répliquée dans une **région/zone distincte**
  (stockage objet, bucket versionné + immuable) ;
- **Surveillance** : chaque sauvegarde réussie/échouée est un événement de
  monitoring ([monitoring-sla.md](monitoring-sla.md) §4).

### 3.2 Vérification

- **Tests de restauration** : restaurer dans un environnement isolé **au moins
  une fois par mois** et comparer des sommes de contrôle (nb clients, encours,
  solde de caisse) ;
- **Contrôle automatique** : script de restauration de test dans un conteneur
  jetable + rapport des écarts (voir §6).

## 4. Sauvegardes Redis & objets

### 4.1 Redis

- **AOF activé** (`appendonly yes`) + sauvegarde RDB périodique ; volume
  `redis_data` inclus dans les sauvegardes (copie à chaud du dump) ;
- **Cas particulier — compteurs de reçus** : en cas de perte Redis, la
  **reprise** se fait par `MAX(receipt_no) + 1` en base par (tenant, caisse,
  jour) — les compteurs Redis sont **recréables** (offline-sync.md §15 point 4) ;
- **File de synchro** : les opérations en file sont **dupliquées dans
  PostgreSQL** (`sync_queue`) — Redis n'est jamais la seule copie
  ([offline-sync.md](offline-sync.md) §8).

### 4.2 Objets stockés (pièces KYC, reçus, exports)

| Mécanisme                | Détail                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------- |
| **Versioning du bucket** | Chaque version conservée (protection contre l'écrasement)                                      |
| **Immutabilité**         | Rétention WORM sur les pièces KYC (obligations de conservation)                                |
| **Réplication**          | Bucket répliqué dans une seconde région                                                        |
| **Purge**                | Les pièces hors-ligne sont téléversées puis purgées localement ([security.md](security.md) §4) |

## 5. Plan de reprise (PRA) & continuité (PCA)

### 5.1 Scénarios

| Scénario                     | Type | Réponse                                                                  |
| ---------------------------- | ---- | ------------------------------------------------------------------------ |
| **Incident mineur**          | PCA  | Redémarrage des conteneurs, restauration Redis, bascule fournisseur      |
| **Perte d'un nœud DB**       | PRA  | Bascule réplica / restauration PITR                                      |
| **Perte de données massive** | PRA  | Restauration PITR (point de restauration choisi) + re-synchro hors-ligne |
| **Perte de la région**       | PRA  | Bascule vers la région secondaire (RTO ≥ 4 h)                            |
| **Suppression / corruption** | PRA  | Restauration à un instant antérieur (audit des écarts)                   |

### 5.2 Procédure de restauration PostgreSQL (résumé)

```
1. ISOLER   → arrêter l'API (maintenance), empêcher les nouvelles écritures
2. CHOISIR  → déterminer le point de restauration (PITR) avec les parties prenantes
3. RESTAURER→ pg_restore / PITR dans un environnement isolé, vérifier l'intégrité
4. VALIDER  → contrôles de cohérence (écritures équilibrées, soldes de caisse,
              nb contrats, dernière séquence de reçus)
5. BASCULER → pointer l'API vers la base restaurée, rouvrir le service
6. RATTRAPER→ les opérations hors-ligne en attente sont re-synchronisées
              (idempotence — offline-sync.md §6)
7. TRACER   → rapport d'incident (audit, leçons apprises)
```

### 5.3 Rôles & astreinte

| Rôle                       | Responsabilité                                   |
| -------------------------- | ------------------------------------------------ |
| **Administrateur système** | Sauvegardes, restauration, infrastructure        |
| **Responsable technique**  | Décision du point de restauration, communication |
| **Dirigeant IMF**          | Arbitrage (perte de X minutes vs continuité)     |
| **Support N1/N2**          | Bascule de service, communication opérateurs     |

- **Astreinte** : contact joignable 24/7 (rôle défini, playbook disponible) ;
- **Communication** : modèle de message aux opérateurs et aux clients en cas
  d'indisponibilité prolongée.

## 6. Tests & exercices

| Test                         | Fréquence   | Objectif                                                    |
| ---------------------------- | ----------- | ----------------------------------------------------------- |
| **Restauration automatique** | Mensuel     | Script jetable : restaurer, contrôler, rapporter les écarts |
| **Exercice PRA complet**     | Trimestriel | Basculer vers la copie de secours, servir le trafic de test |
| **Test de numérotation**     | Trimestriel | Reprise des compteurs Redis après restauration (MAX+1)      |
| **Test hors-ligne**          | Trimestriel | Re-synchronisation massive après restauration (idempotence) |
| **Revue du plan**            | Semestriel  | Mise à jour des RPO/RTO, des rôles, des contacts            |

> Chaque exercice produit un **rapport** (écarts, durées, actions) — archivé et
> suivi dans le registre des risques ([planning.md](planning.md) §7).

> **✅ Exercice SP20-T3 (12/08/2026) — réussi** : dump/restore réel exécuté sur
> la base locale (pg_dump custom → pg_restore sur base de secours jetable).
> Contrôles : **16/16 tables identiques** (comptes source = secours), RLS
> active avec force (tenants, clients, contracts, cash_operations, audit_log),
> 27 fonctions `app_*` intactes, GRANTs conformes (aucun accès direct à
> `support_sessions`). L'exercice a **révélé et permis de corriger un écart de
> sécurité** (default privileges global). Comptes de restauration : ~1 min pour
> 510 Ko de dump (RTO cible 4 h très largement couvert).

## 7. Récupération hors-ligne après sinistre

Après restauration du serveur, les appareils (mobile agent, desktop) doivent
**converger** vers la base restaurée :

1. Les opérations en attente dans les files locales sont **re-poussées**
   (idempotence `client_uuid` — aucune duplication) ;
2. Les opérations que la restauration aurait fait **perdre** (émises après le
   point de restauration) sont détectées : le serveur répond « inconnu » et
   l'appareil les **ré-intègre** (statut `rejetée`/résolution, jamais de perte
   silencieuse) ;
3. Les **numéros de reçus** sont ré-attribués en continu (séquence MAX+1) ;
4. Les référentiels (produits, taux) sont re-pullés (delta depuis la version
   restaurée).

> Ce point est critique : le hors-ligne peut contenir des opérations **plus
> récentes** que la restauration — le mécanisme de conflit
> ([offline-sync.md](offline-sync.md) §7) les préserve.

## 8. Matrice de référence

| Référence                                     | Sujet                                     |
| --------------------------------------------- | ----------------------------------------- |
| [security.md](security.md) §6                 | Exigence : sauvegardes chiffrées, PRA/PCA |
| [monitoring-sla.md](monitoring-sla.md)        | Alertes, supervision, SLA                 |
| [offline-sync.md](offline-sync.md) §6, §7, §8 | Idempotence, conflits, reprise Redis      |
| [deployment.md](deployment.md) §3             | Compose prod, volumes, secrets            |
| [database-schema.md](database-schema.md) §8.6 | `sync_queue` (duplication en base)        |
