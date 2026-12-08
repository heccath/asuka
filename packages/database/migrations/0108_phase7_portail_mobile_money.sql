-- Phase 7 (portail client et paiements mobile money) :
--  1. `products.souscription_en_ligne` / `.libre_service` (fin-B1, constat
--     plan-erp-global.md:431 — ces colonnes n'existaient pas) : catalogue
--     client filtré par souscription en ligne.
--  2. `client_documents.mime_type` / `.size_bytes` : contrôle de type et de
--     taille au dépôt de pièce (absent avant cette phase — storage_ref était
--     un simple texte, jamais validé).
--  3. `clients.notification_channel` : préférence SMS/e-mail/les deux,
--     absente avant cette phase (aucun canal de notification n'était choisi
--     par le destinataire, toujours imposé par l'appelant).
--  4. Compte utilisateur SYSTÈME dédié : certains traitements automatiques
--     (ici, la réconciliation mobile money déclenchée par un webhook, donc
--     SANS session utilisateur) doivent tracer un acteur dans des colonnes
--     `created_by UUID REFERENCES users(id)` NOT NULLables ailleurs dans le
--     schéma (ex. `repayments.created_by`). Un planificateur interne
--     (scheduler/jobs.ts) passe déjà une étiquette texte libre pour l'audit
--     quand la colonne n'est PAS une vraie FK (`computeProvisions(period,
--     'planificateur')`) — mais `repayments.created_by` EST une FK, donc il
--     faut un utilisateur réel. Compte désactivé (jamais utilisable pour se
--     connecter), hash de mot de passe inutilisable (aléatoire, jamais
--     communiqué).
--  5. `mobile_money_payments` : idempotence par (provider, provider_transaction_id)
--     — deux notifications du même paiement webhook ne produisent qu'UNE
--     ligne (critère de sortie explicite de la phase 7). Réconciliation via
--     `transit_accounts` (table scaffold existante depuis la migration 0001,
--     jamais alimentée avant cette phase) : l'argent reçu reste « en
--     transit » jusqu'à son rattachement à un contrat identifié.

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS souscription_en_ligne BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS libre_service BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE client_documents
  ADD COLUMN IF NOT EXISTS mime_type VARCHAR(100),
  ADD COLUMN IF NOT EXISTS size_bytes INTEGER;

ALTER TABLE clients
  ADD COLUMN IF NOT EXISTS notification_channel VARCHAR(10) NOT NULL DEFAULT 'sms';

-- Compte système (réconciliation mobile money) : un seul, repéré par e-mail
-- technique. `password_hash` est un hash aléatoire (jamais distribué) et
-- `status = 'desactive'` empêche toute connexion même si le hash fuitait.
INSERT INTO users (level, email, password_hash, status)
SELECT 'operateur', 'systeme.mobile-money@asuka.internal',
       encode(gen_random_bytes(32), 'hex'), 'desactive'
WHERE NOT EXISTS (
  SELECT 1 FROM users WHERE email = 'systeme.mobile-money@asuka.internal'
);

CREATE TABLE IF NOT EXISTS mobile_money_payments (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider               VARCHAR(40) NOT NULL,
  provider_transaction_id VARCHAR(120) NOT NULL,
  client_id              UUID NOT NULL REFERENCES clients(id),
  contract_id             UUID REFERENCES contracts(id),
  amount                 NUMERIC(19,2) NOT NULL,
  status                 VARCHAR(20) NOT NULL DEFAULT 'recu',
  transit_account_id      UUID REFERENCES transit_accounts(id),
  raw_payload            JSONB,
  received_at            timestamptz NOT NULL DEFAULT now(),
  reconciled_at           timestamptz,
  UNIQUE (provider, provider_transaction_id)
);

CREATE INDEX IF NOT EXISTS idx_mobile_money_payments_client ON mobile_money_payments (client_id);
CREATE INDEX IF NOT EXISTS idx_mobile_money_payments_contract ON mobile_money_payments (contract_id);

-- RLS : table enfant de `clients` (même patron que les autres tables
-- enfants depuis la migration 0057 — isolation par structure héritée
-- transitivement via le client).
ALTER TABLE mobile_money_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE mobile_money_payments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS structure_isolation ON mobile_money_payments;
CREATE POLICY structure_isolation ON mobile_money_payments
  USING (EXISTS (SELECT 1 FROM clients p WHERE p.id = mobile_money_payments.client_id))
  WITH CHECK (EXISTS (SELECT 1 FROM clients p WHERE p.id = mobile_money_payments.client_id));

GRANT SELECT, INSERT, UPDATE ON mobile_money_payments TO asuka_app;
GRANT SELECT, UPDATE ON transit_accounts TO asuka_app;
