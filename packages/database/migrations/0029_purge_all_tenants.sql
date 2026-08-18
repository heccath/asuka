-- =============================================================================
-- Migration 0029 : purge totale des données de test/seed de la base
--
-- 1. Supprime TOUS les tenants opérateurs (DEMO, RECIT2, TESTPF*, TESTSUP…)
--    et toutes leurs données (ordre FK descendant). Ne conserve QUE le
--    compte super admin plateforme (tenant_id IS NULL) — « le compte qui
--    doit tout paramétrer ».
-- 2. Ajoute le rôle « chef_agence » au template plateforme (les opérateurs
--    créés via /pf/operateurs clonent ces templates — cf. 0014) : nécessaire
--    car le tenant DEMO (source historique des copies E2E) disparaît.
--
-- Les référentiels (plan comptable, produits, templates de rôles) restent
-- provisionnés au niveau plateforme (tenant_id NULL) ou à l'onboarding
-- (app_platform_create_tenant) — aucune donnée factice ne revient.
-- =============================================================================

-- 1. Suppression de tous les tenants opérateurs (ordre FK descendant).
--    La table tenants ne porte QUE des opérateurs : le super admin plateforme
--    est un utilisateur tenant_id NULL (pas un tenant) — aucun tenant à
--    préserver.
DO $$
DECLARE
  tid uuid;
BEGIN
  FOR tid IN SELECT id FROM tenants LOOP
    PERFORM set_config('app.audit_maintenance', 'on', false);

    DELETE FROM audit_log WHERE tenant_id = tid
       OR user_id IN (SELECT id FROM users WHERE tenant_id = tid);
    DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = tid);
    DELETE FROM otp_codes WHERE user_id IN (SELECT id FROM users WHERE tenant_id = tid);
    DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE tenant_id = tid);
    DELETE FROM journal_lines WHERE tenant_id = tid;
    DELETE FROM journal_entries WHERE tenant_id = tid;
    DELETE FROM bank_accounts WHERE tenant_id = tid;
    DELETE FROM chart_accounts WHERE tenant_id = tid;
    DELETE FROM cash_operations WHERE tenant_id = tid;
    DELETE FROM cash_transfers WHERE from_register IN (SELECT id FROM cash_registers WHERE tenant_id = tid);
    DELETE FROM discrepancy_procedures WHERE closure_id IN
      (SELECT id FROM cash_closures WHERE register_id IN (SELECT id FROM cash_registers WHERE tenant_id = tid));
    DELETE FROM cash_counts WHERE closure_id IN
      (SELECT id FROM cash_closures WHERE register_id IN (SELECT id FROM cash_registers WHERE tenant_id = tid));
    DELETE FROM cash_closures WHERE register_id IN (SELECT id FROM cash_registers WHERE tenant_id = tid);
    DELETE FROM disbursements WHERE tenant_id = tid;
    DELETE FROM cash_registers WHERE tenant_id = tid;
    DELETE FROM billing_payments WHERE tenant_id = tid;
    DELETE FROM billing_invoices WHERE tenant_id = tid;
    DELETE FROM repayments WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = tid)
       OR installment_id IN (SELECT id FROM installments WHERE tenant_id = tid);
    DELETE FROM arrears WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = tid)
       OR installment_id IN (SELECT id FROM installments WHERE tenant_id = tid);
    DELETE FROM installments WHERE tenant_id = tid;
    DELETE FROM loan_schedules WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = tid);
    DELETE FROM guarantees WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = tid);
    DELETE FROM write_offs WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = tid);
    DELETE FROM savings_transactions WHERE account_id IN
      (SELECT id FROM savings_accounts WHERE tenant_id = tid);
    DELETE FROM savings_accounts WHERE tenant_id = tid;
    DELETE FROM loan_evaluations WHERE application_id IN
      (SELECT id FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = tid));
    DELETE FROM committee_votes WHERE application_id IN
      (SELECT id FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = tid));
    DELETE FROM application_decisions WHERE application_id IN
      (SELECT id FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = tid));
    DELETE FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = tid);
    DELETE FROM client_documents WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = tid);
    DELETE FROM kyc_refusals WHERE tenant_id = tid;
    DELETE FROM kyc_checks WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = tid);
    DELETE FROM contracts WHERE tenant_id = tid;
    DELETE FROM solidary_groups WHERE tenant_id = tid;
    DELETE FROM provisions WHERE tenant_id = tid;
    DELETE FROM integration_configs WHERE tenant_id = tid;
    DELETE FROM clients WHERE tenant_id = tid;
    DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE tenant_id = tid);
    DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE tenant_id = tid);
    DELETE FROM products WHERE tenant_id = tid;
    DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE tenant_id = tid);
    DELETE FROM roles WHERE tenant_id = tid;
    DELETE FROM users WHERE tenant_id = tid;
    DELETE FROM structures WHERE tenant_id = tid;
    DELETE FROM notification_templates WHERE tenant_id = tid;
    DELETE FROM notifications WHERE tenant_id = tid;
    DELETE FROM tenant_feature_flags WHERE tenant_id = tid;
    DELETE FROM billing_invoices WHERE tenant_id = tid;
    DELETE FROM tenants WHERE id = tid;
  END LOOP;
END $$;

-- 2. Template plateforme : rôle « chef_agence » (miroir de la 0024 DEMO).
INSERT INTO roles (tenant_id, code, name, is_template)
SELECT NULL, 'chef_agence', 'Chef d''agence', true
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE tenant_id IS NULL AND code = 'chef_agence');

INSERT INTO role_permissions (role_id, module, action)
SELECT t.id, p.module, p.action
FROM roles t
CROSS JOIN (VALUES
  ('tableau_de_bord','lire'), ('tableau_de_bord','exporter'),
  ('prospects','lire'), ('prospects','creer'), ('prospects','modifier'),
  ('clients','lire'), ('clients','creer'), ('clients','modifier'),
  ('demandes','lire'), ('demandes','creer'),
  ('credits','lire'), ('credits','exporter'),
  ('groupes','lire'), ('groupes','creer'),
  ('tontines','lire'), ('epargne','lire'),
  ('caisse','lire'), ('caisse','creer'), ('caisse','cloturer'),
  ('recouvrement','lire'), ('recouvrement','executer'),
  ('remboursements','lire'), ('remboursements','executer'),
  ('comptabilite','lire'),
  ('reporting','lire'), ('reporting','exporter'),
  ('parametrage','lire'),
  ('utilisateurs','lire'), ('utilisateurs','configurer'),
  ('notifications','lire'), ('notifications','envoyer'),
  ('roles','lire'), ('roles','creer'), ('roles','modifier')
) AS p(module, action)
WHERE t.tenant_id IS NULL AND t.code = 'chef_agence'
ON CONFLICT (role_id, module, action) DO NOTHING;