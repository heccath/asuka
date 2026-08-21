-- 0037 : colonnes invitation pour flux "mot de passe à la première connexion".
-- Le password_hash reste NOT NULL (hash temporaire bidon si invitation).

ALTER TABLE users
  ADD COLUMN invite_token   VARCHAR(64)  NULL,
  ADD COLUMN invite_expires_at TIMESTAMPTZ NULL;

CREATE UNIQUE INDEX idx_users_invite_token ON users(invite_token) WHERE invite_token IS NOT NULL;
