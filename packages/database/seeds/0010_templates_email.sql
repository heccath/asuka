-- =============================================================================
-- Seed 0010 : templates d'email d'authentification
--
-- Mêmes contenus que la migration 0063 §3, réinjectés par le SEED.
--
-- Pourquoi en double : `notification_templates` est purgée par
-- `resetBusinessData` (elle ne fait pas partie des référentiels conservés par
-- `KEEP_TABLES`). Les tests supprimant donc les templates, une migration
-- rejouée ne les remettrait pas — et l'envoi d'email de création de compte
-- échouerait sur « template 'compte_cree' introuvable ».
--
-- Ce seed est idempotent (ON CONFLICT DO NOTHING).
-- =============================================================================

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
ON CONFLICT (code) DO NOTHING;