-- =============================================================================
-- Migration 0051 — Workflow d'approbation des utilisateurs (BUG-3-002,
-- campagne de recette 3 / DG-06)
--
-- Problème : `utilisateurs.approuver` est octroyé (dg, 0030) mais aucune
-- route ne l'exploite — la création d'un utilisateur via le portail est
-- directe, sans double validation.
--
-- Correctif : un utilisateur créé par le back-office démarre désormais en
-- statut `en_attente` et doit être approuvé (ou refusé, motif obligatoire)
-- par un porteur de `utilisateurs.approuver` distinct du créateur.
-- Le login reste bloqué tant que le compte n'est pas `actif`.
-- =============================================================================

-- Nouveaux statuts du cycle de vie :
--  - en_attente : compte créé, en attente d'approbation (login bloqué) ;
--  - refusee    : demande de compte refusée (motif dans status_motif).
-- NB : requis PG ≥ 12 pour ALTER TYPE ... ADD VALUE dans une transaction.
ALTER TYPE user_status ADD VALUE IF NOT EXISTS 'en_attente' AFTER 'actif';
ALTER TYPE user_status ADD VALUE IF NOT EXISTS 'refusee' AFTER 'suspendu';

-- Motif du dernier refus / changement de statut (affiché au demandeur).
ALTER TABLE users ADD COLUMN IF NOT EXISTS status_motif TEXT;
COMMENT ON COLUMN users.status_motif IS 'Motif du dernier refus ou changement de statut (workflow BUG-3-002)';

-- Index sur le statut pour la file d\'approbation (GET /portal/users/pending).
CREATE INDEX IF NOT EXISTS idx_users_status ON users (status) WHERE deleted_at IS NULL;
