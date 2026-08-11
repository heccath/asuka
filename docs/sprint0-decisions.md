# Sprint 0 — Fiche de décisions & points à signer (PO)

> Livrable **SP0-T1** (backlog v1) + **SP0-T6/T7** (cibles DRP & monitoring).
> À valider en séance avec le Product Owner — chaque ligne signée devient une
> décision actée (consignée dans [ADR/](adr/) quand elle est technique).

## 1. Périmètre MVP confirmé (extrait du backlog v1)

Le périmètre MVP = sprints 3 → 9 ([backlog.md](backlog.md) §4) : clients/KYC,
crédits (évaluation → décaissement), caisse, remboursements, **pilote**.
Hors MVP : comptabilité avancée, recouvrement contentieux, plateforme multi-opérateurs.

| Décision                | Proposition                                                | À signer |
| ----------------------- | ---------------------------------------------------------- | -------- |
| D1 — Périmètre MVP      | Sprints 3–9 tel que backloggé ; 55 stories, ~35 écrans     | ☐        |
| D2 — Écrans v2          | Élaborés **après** la v1 (reporting §9, multi-tenant §8.3) | ☐        |
| D3 — ORM / migrations   | **SQL natif + Drizzle query builder** (ADR-001)            | ☐        |
| D4 — Protocole sync     | 4 endpoints `/sync/*` (ADR-002) — spec OpenAPI figée       | ☐        |
| D5 — Multi-tenant       | Base partagée + RLS (ADR-003)                              | ☐        |
| D6 — Numérotation reçus | Côté serveur, Redis INCR (ADR-004)                         | ☐        |
| D7 — Comptabilité       | Partie double intégrée dès la caisse (ADR-005)             | ☐        |

## 2. Cibles DRP proposées (SP0-T6)

> Extrait de [backup-disaster-recovery.md](backup-disaster-recovery.md) §1 —
> cibles proposées, **à confirmer par le PO**.

| Élément                        | Proposition v1                                                               |
| ------------------------------ | ---------------------------------------------------------------------------- |
| **RPO** (perte de données max) | **5 minutes** (WAL archiving continu + pg_basebackup journalier)             |
| **RTO** (reprise max)          | **4 heures** (runbook restauré, procédure testée en staging)                 |
| Fréquence sauvegarde           | Base : PITR continu ; fichier (S3) : quotidien + immuable                    |
| Test de restauration           | **Mensuel en staging** (automatisé via [scripts/backup](../scripts/backup/)) |
| Points de restauration         | Dernier valide + J-1 ; conservation : 35 jours (PITR), 13 mois (mensuel)     |

## 3. Pénalités SLA (SP0-T7)

> Extrait de [monitoring-sla.md](monitoring-sla.md) §5 — **à définir
> contractuellement** avec le PO (abonnement SaaS).

| Niveau   | Disponibilité mensuelle | Proposition de pénalité             |
| -------- | ----------------------- | ----------------------------------- |
| Standard | 99,0 %                  | Remise 5 % sur l'abonnement du mois |
| Renforcé | 99,5 %                  | Remise 10 % + crédits               |
| Critique | 99,9 % (pilotes)        | Crédits + SLA dédié                 |

## 4. Lancement du backlog v1 (SP0-T1)

- **Points par épic** : inchangés vs [planning.md](planning.md) §3 (ordres de
  grandeur, marge 35 % incluse) — la **ré-estimation collective** (poker planning)
  se tient au premier sprint planning avec l'équipe ;
- **Risques prioritaires** : n° 1 hors-ligne (spike SP0-T8), n° 2 conformité
  (LCB-FT/RGPD), n° 3 multi-tenant (ADR-003).
