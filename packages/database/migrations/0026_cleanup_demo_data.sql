-- =============================================================================
-- Migration 0026 : nettoyage des données de démonstration (test approfondi)
--
-- 1. Supprime le tenant PILOT1 « IMF Soleil Microfinance » et toutes ses
--    données (le seed 0005 est vidé — plus aucune donnée factice à l'écran) ;
-- 2. Provisionne le compte super admin plateforme (recit-pf@test.test) s'il
--    n'existe pas — « le compte qui doit tout paramétrer » : crée les
--    opérateurs, active le wizard, configure tout. Le rôle super_admin
--    plateforme vient de la migration 0014.
-- Le tenant DEMO (0001-0004) est conservé : il ne porte AUCUN compte
-- utilisateur (invisible) — c'est la source des modèles de rôles copiés par
-- les nouveaux opérateurs (app_platform_create_tenant) et l'E2E.
-- =============================================================================

-- 1. Suppression du tenant PILOT1 (ordre FK descendant).
DO $$
DECLARE pid uuid;
BEGIN
  SELECT id INTO pid FROM tenants WHERE code = 'PILOT1';
  IF pid IS NULL THEN
    RETURN;
  END IF;

  PERFORM set_config('app.audit_maintenance', 'on', false);

  DELETE FROM audit_log WHERE tenant_id = pid;
  DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id = pid);
  DELETE FROM otp_codes WHERE user_id IN (SELECT id FROM users WHERE tenant_id = pid);
  DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE tenant_id = pid);
  DELETE FROM journal_lines WHERE tenant_id = pid;
  DELETE FROM journal_entries WHERE tenant_id = pid;
  DELETE FROM bank_accounts WHERE tenant_id = pid;
  DELETE FROM chart_accounts WHERE tenant_id = pid;
  DELETE FROM cash_operations WHERE tenant_id = pid;
  DELETE FROM cash_transfers WHERE from_register IN (SELECT id FROM cash_registers WHERE tenant_id = pid);
  DELETE FROM discrepancy_procedures WHERE closure_id IN
    (SELECT id FROM cash_closures WHERE register_id IN (SELECT id FROM cash_registers WHERE tenant_id = pid));
  DELETE FROM cash_counts WHERE closure_id IN
    (SELECT id FROM cash_closures WHERE register_id IN (SELECT id FROM cash_registers WHERE tenant_id = pid));
  DELETE FROM cash_closures WHERE register_id IN (SELECT id FROM cash_registers WHERE tenant_id = pid);
  DELETE FROM disbursements WHERE tenant_id = pid;
  DELETE FROM cash_registers WHERE tenant_id = pid;
  DELETE FROM repayments WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = pid)
     OR installment_id IN (SELECT id FROM installments WHERE tenant_id = pid);
  DELETE FROM arrears WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = pid)
     OR installment_id IN (SELECT id FROM installments WHERE tenant_id = pid);
  DELETE FROM installments WHERE tenant_id = pid;
  DELETE FROM loan_schedules WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = pid);
  DELETE FROM guarantees WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = pid);
  DELETE FROM repayments WHERE contract_id IN (SELECT id FROM contracts WHERE tenant_id = pid);
  DELETE FROM savings_transactions WHERE account_id IN
    (SELECT id FROM savings_accounts WHERE tenant_id = pid);
  DELETE FROM savings_accounts WHERE tenant_id = pid;
  DELETE FROM loan_evaluations WHERE application_id IN
    (SELECT id FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = pid));
  DELETE FROM committee_votes WHERE application_id IN
    (SELECT id FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = pid));
  DELETE FROM application_decisions WHERE application_id IN
    (SELECT id FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = pid));
  DELETE FROM loan_applications WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = pid);
  DELETE FROM client_documents WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = pid);
  DELETE FROM kyc_refusals WHERE tenant_id = pid;
  DELETE FROM kyc_checks WHERE client_id IN (SELECT id FROM clients WHERE tenant_id = pid);
  DELETE FROM contracts WHERE tenant_id = pid;
  DELETE FROM solidary_groups WHERE tenant_id = pid;
  DELETE FROM clients WHERE tenant_id = pid;
  DELETE FROM product_fees WHERE product_id IN (SELECT id FROM products WHERE tenant_id = pid);
  DELETE FROM product_parameters WHERE product_id IN (SELECT id FROM products WHERE tenant_id = pid);
  DELETE FROM products WHERE tenant_id = pid;
  DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE tenant_id = pid);
  DELETE FROM roles WHERE tenant_id = pid;
  DELETE FROM users WHERE tenant_id = pid;
  DELETE FROM structures WHERE tenant_id = pid;
  DELETE FROM notification_templates WHERE tenant_id = pid;
  DELETE FROM notifications WHERE tenant_id = pid;
  DELETE FROM tenant_feature_flags WHERE tenant_id = pid;
  DELETE FROM billing_invoices WHERE tenant_id = pid;
  DELETE FROM tenants WHERE id = pid;
END $$;

-- 2. Super admin plateforme (idempotent) — « le compte qui doit tout
--    paramétrer ». Mot de passe : Asuka2026!Recette (hash bcrypt).
INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status)
SELECT NULL, NULL, 'plateforme', 'recit-pf@test.test', '+221700000099',
       '$2b$10$l3a292I766LJ7q38EKzz4eFgC9AmZui3V.hHa78zvzKIeC4YuZvTe', 'actif'
WHERE NOT EXISTS (SELECT 1 FROM users WHERE email = 'recit-pf@test.test');

INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
FROM users u
JOIN roles r ON r.tenant_id IS NULL AND r.code = 'super_admin'
WHERE u.email = 'recit-pf@test.test'
  AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role_id = r.id);
