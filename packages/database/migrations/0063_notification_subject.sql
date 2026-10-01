-- ============================================================================
-- 0063 — Objet d'un email + templates d'authentification
--
-- Prépare l'envoi d'emails (SMTP Gmail) : jusqu'ici le canal `email` existait
-- dans le code et les tables, mais `notification_templates` n'avait pas de
-- colonne d'objet et ne contenait AUCUN template — aucun email n'était donc
-- possible, y compris pour la création de compte ou l'invitation.
--
-- 1. `subject` : un email sans objet est inutilisable (Gmail le classe en
--    spam). Le canal SMS n'en a pas besoin, d'où une colonne nullable.
--
-- 2. `code` UNIQUE : la règle venait de `UNIQUE(tenant_id, code)`. Après la
--    suppression de `tenants` (0052), `code` n'a PLUS AUCUNE contrainte
--    d'unicité — `notificationTemplate.findFirst({ where: { code } })` peut
--    donc renvoyer un modèle au hasard. On rétablit l'unicité sur `code`.
--
-- 3. Templates d'authentification : compte créé (avec mot de passe),
--    invitation (définir son mot de passe), réinitialisation.
-- ============================================================================

BEGIN;

-- --- 1. Objet de l'email ---------------------------------------------------
ALTER TABLE notification_templates
  ADD COLUMN IF NOT EXISTS subject varchar(160);

-- --- 2. Unicité du code (perdue avec la table `tenants`) -------------------
CREATE UNIQUE INDEX IF NOT EXISTS notification_templates_code_key
  ON notification_templates (code);

-- --- 3. Templates d'authentification ----------------------------------------
-- Corps en texte brut, variables entre accolades (cf. renderTemplate).
-- L'URL d'invitation est passée via la variable {lien} : le back-office
-- construit le lien complet (il connaît le domaine public de l'app).
--
-- ⚠️ Ces templates sont aussi réinjectés par le seed 0010 : la table
-- `notification_templates` est purgée par `resetBusinessData` (elle ne fait
-- pas partie des référentiels préservés), donc une migration rejouée ne
-- les remettrait pas. Le seed garantit leur présence après chaque purge.
INSERT INTO notification_templates (code, channel, subject, body, variables)
VALUES
  (
    'compte_cree',
    'email',
    'Votre compte Asuka est actif',
    E'Bonjour {prenom},\n\nVotre compte Asuka a été créé et est déjà actif.\n\nIdentifiant : {email}\nMot de passe provisoire : {mot_de_passe}\n\nConnexion : {lien}\n\nÀ bientôt,\nL''équipe Asuka',
    ARRAY['prenom', 'email', 'mot_de_passe', 'lien']
  ),
  (
    'invitation',
    'email',
    'Vous avez été invité sur Asuka',
    E'Bonjour {prenom},\n\nUn compte vous a été créé sur Asuka.\nDéfinissez votre mot de passe pour l''activer :\n\n{lien}\n\nCe lien est valable 7 jours.',
    ARRAY['prenom', 'email', 'lien']
  ),
  (
    'mot_de_passe_reinitialise',
    'email',
    'Votre mot de passe Asuka a été modifié',
    E'Bonjour {prenom},\n\nLe mot de passe de votre compte Asuka vient d''être modifié.\n\nSi vous n''êtes pas à l''origine de cette demande, contactez immédiatement votre administrateur.\n\nConnexion : {lien}',
    ARRAY['prenom', 'email', 'lien']
  )
ON CONFLICT (code) DO UPDATE
  SET subject = EXCLUDED.subject,
      body    = EXCLUDED.body,
      variables = EXCLUDED.variables;

COMMIT;