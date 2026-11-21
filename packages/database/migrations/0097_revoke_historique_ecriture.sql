-- =============================================================================
-- Migration 0097 : l'historique des produits et des règles est en AJOUT SEUL
-- pour le rôle applicatif.
--
-- Les migrations 0095/0096 n'accordaient que SELECT/INSERT, mais asuka_app
-- reçoit aussi des privilèges par défaut (ALTER DEFAULT PRIVILEGES) qui lui
-- donnaient UPDATE/DELETE sur les tables nouvellement créées. On les retire
-- explicitement. Les suppressions en cascade depuis products / business_rules
-- (exécutées par les contraintes de clé étrangère) ne sont pas concernées.
-- =============================================================================

REVOKE UPDATE, DELETE, TRUNCATE ON product_versions FROM asuka_app;
REVOKE UPDATE, DELETE, TRUNCATE ON business_rule_history FROM asuka_app;
GRANT SELECT, INSERT ON product_versions TO asuka_app;
GRANT SELECT, INSERT ON business_rule_history TO asuka_app;

-- business_rules : suppression logique uniquement (deleted_at).
REVOKE DELETE, TRUNCATE ON business_rules FROM asuka_app;
GRANT SELECT, INSERT, UPDATE ON business_rules TO asuka_app;
