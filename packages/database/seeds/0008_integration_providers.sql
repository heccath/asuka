-- =============================================================================
-- Seed 0008 : catalogue des fournisseurs d'intégration
--
-- Ces lignes étaient insérées par la migration 0015. C'est un RÉFÉRENTIEL de
-- fournisseurs tiers, pas une donnée d'opérateur : il doit survivre à toute
-- purge de données métier (resetBusinessData le préserve désormais).
--
-- On le rejoue ici pour deux raisons :
--   1. la 0015 s'est exécutée AVANT le passage à l'opérateur unique ; le
--      référentiel a depuis été vidé par les purges de test, laissant
--      l'intégration cassée (« Fournisseur inconnu : WAVE ») ;
--   2. le rattacher au seed le rend restaurable en une commande
--      (`yarn workspace @repo/database seed`) au lieu d'exiger un reset.
--
-- Idempotent : ON CONFLICT (code) DO NOTHING.
-- =============================================================================
INSERT INTO integration_providers (code, name, category, is_aggregator) VALUES
  ('WAVE', 'Wave Mobile Money', 'mobile_money', false),
  ('ORANGE_MONEY', 'Orange Money', 'mobile_money', false),
  ('MTN_MOMO', 'MTN MoMo', 'mobile_money', false),
  ('AGGREGATOR', 'Agrégateur mobile money', 'mobile_money', true),
  ('BANK_WS', 'Banque — API partenaire', 'banque', false),
  ('SMS_GW', 'Passerelle SMS', 'sms', false),
  ('EMAIL_SMTP', 'SMTP transactionnel', 'email', false)
ON CONFLICT (code) DO NOTHING;
