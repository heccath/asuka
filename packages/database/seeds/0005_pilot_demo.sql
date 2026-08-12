-- =============================================================================
-- Seed 0005 : jeu de données de recette pilote (SP9-T2 — recette-pilote.md)
--
-- Tenant « PILOT1 » (IMF Soleil Microfinance) : structures, rôles, utilisateurs,
-- produits, clients KYC, contrats de crédit (actif / soldé / impayé), échéances,
-- arriérés, épargne, caisse — pour la recette terrain et la formation.
--
-- Comptes de démonstration (mot de passe par défaut « Asuka2026!Pilote »,
-- DG : « Soleil2026!DG ») :
--   dg@soleil.imf            Directeur général
--   comptable@soleil.imf     Comptable
--   caissier@soleil.imf      Caissier — Siège
--   caissier.dakar@soleil.imf  Caissier — Agence Dakar
--   agent@soleil.imf        Agent de crédit — Dakar
--   agent.thies@soleil.imf  Agent de crédit — Thiès
--   recouvrement@soleil.imf Agent de recouvrement
--
-- Idempotent (ON CONFLICT / NOT EXISTS). RLS contournée : les seeds tournent
-- en rôle superutilisateur postgres (scripts/seed.mjs).
-- ⚠️ Montants indicatifs (arrondis à 2 décimales, somme des échéances ≈ montant
-- octroyé) — jeu de données de démonstration, pas une simulation exacte.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tenant pilote
-- ---------------------------------------------------------------------------
INSERT INTO tenants (code, name, country, base_currency, status)
VALUES ('PILOT1', 'IMF Soleil Microfinance', 'SN', 'XOF', 'actif')
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Structures (siège + 2 agences)
-- ---------------------------------------------------------------------------
INSERT INTO structures (tenant_id, parent_id, type, name, zone)
SELECT t.id, NULL, 'siege', 'Siège — Dakar Plateau', 'Dakar'
FROM tenants t WHERE t.code = 'PILOT1'
  AND NOT EXISTS (SELECT 1 FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Siège — Dakar Plateau');

INSERT INTO structures (tenant_id, parent_id, type, name, zone)
SELECT t.id, NULL, 'agence', 'Agence Dakar — Médina', 'Dakar'
FROM tenants t WHERE t.code = 'PILOT1'
  AND NOT EXISTS (SELECT 1 FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina');

INSERT INTO structures (tenant_id, parent_id, type, name, zone)
SELECT t.id, NULL, 'agence', 'Agence Thiès', 'Thiès'
FROM tenants t WHERE t.code = 'PILOT1'
  AND NOT EXISTS (SELECT 1 FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Thiès');

-- ---------------------------------------------------------------------------
-- 3. Rôles + permissions (copiées depuis les templates du tenant DEMO)
-- ---------------------------------------------------------------------------
INSERT INTO roles (tenant_id, code, name, is_template)
SELECT t.id, r.code, r.name, false
FROM tenants t
CROSS JOIN (VALUES
  ('dg',          'Directeur général'),
  ('comptable',   'Comptable'),
  ('caissier',    'Caissier'),
  ('comite',      'Comité de crédit'),
  ('agent',       'Agent de terrain'),
  ('recouvrement','Agent de recouvrement')
) AS r(code, name)
WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO role_permissions (role_id, module, action)
SELECT p.id, rp.module, rp.action
FROM roles p
JOIN tenants pt ON pt.id = p.tenant_id
JOIN tenants dt ON dt.code = 'DEMO'
JOIN roles d ON d.tenant_id = dt.id AND d.code = p.code
JOIN role_permissions rp ON rp.role_id = d.id
WHERE pt.code = 'PILOT1'
ON CONFLICT (role_id, module, action) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Utilisateurs (hash bcrypt — voir header pour les mots de passe)
-- ---------------------------------------------------------------------------
INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Siège — Dakar Plateau'),
       'operateur', 'dg@soleil.imf', '+221771234501', '$2b$10$AdLTFQRJ.4OojHyrM7Sn0OWR3JwXGCvu53.dkCkBcAJ9CIbLD5PyK',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Siège — Dakar Plateau'),
       'operateur', 'comptable@soleil.imf', '+221771234502', '$2b$10$DxuFxvEy69GzKWFd.fyR2eJYD3qUxJASek7bKW6rraZ2hueo8RLX.',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Siège — Dakar Plateau'),
       'operateur', 'caissier@soleil.imf', '+221771234503', '$2b$10$DxuFxvEy69GzKWFd.fyR2eJYD3qUxJASek7bKW6rraZ2hueo8RLX.',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'operateur', 'caissier.dakar@soleil.imf', '+221771234504', '$2b$10$DxuFxvEy69GzKWFd.fyR2eJYD3qUxJASek7bKW6rraZ2hueo8RLX.',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'operateur', 'agent@soleil.imf', '+221771234505', '$2b$10$DxuFxvEy69GzKWFd.fyR2eJYD3qUxJASek7bKW6rraZ2hueo8RLX.',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Thiès'),
       'operateur', 'agent.thies@soleil.imf', '+221771234506', '$2b$10$DxuFxvEy69GzKWFd.fyR2eJYD3qUxJASek7bKW6rraZ2hueo8RLX.',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

INSERT INTO users (tenant_id, structure_id, level, email, phone, password_hash, status, mfa_enabled)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Siège — Dakar Plateau'),
       'operateur', 'recouvrement@soleil.imf', '+221771234507', '$2b$10$DxuFxvEy69GzKWFd.fyR2eJYD3qUxJASek7bKW6rraZ2hueo8RLX.',
       'actif', false
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 5. Rattachement des utilisateurs aux rôles
-- ---------------------------------------------------------------------------
INSERT INTO user_roles (user_id, role_id)
SELECT u.id, r.id
FROM tenants t
JOIN users u ON u.tenant_id = t.id
JOIN roles r ON r.tenant_id = t.id
WHERE t.code = 'PILOT1'
  AND ((u.email = 'dg@soleil.imf' AND r.code = 'dg')
    OR (u.email = 'comptable@soleil.imf' AND r.code = 'comptable')
    OR (u.email IN ('caissier@soleil.imf', 'caissier.dakar@soleil.imf') AND r.code = 'caissier')
    OR (u.email IN ('agent@soleil.imf', 'agent.thies@soleil.imf') AND r.code = 'agent')
    OR (u.email = 'recouvrement@soleil.imf' AND r.code = 'recouvrement'))
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 6. Produits : MCI (copie des paramètres DEMO) + EPG (épargne)
-- ---------------------------------------------------------------------------
INSERT INTO products (tenant_id, code, name, type, currencies, status)
SELECT t.id, 'MCI', 'Micro-crédit individuel', 'credit_individuel'::product_type, '{XOF}', 'actif'::product_status
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO product_parameters (product_id, key, value)
SELECT p.id, kv.key, to_jsonb(kv.value)
FROM products p
JOIN tenants t ON t.id = p.tenant_id
CROSS JOIN (VALUES
  ('montant_min','25000'), ('montant_max','5000000'),
  ('duree_min','1'), ('duree_max','24'),
  ('taux_mode','decroissant'), ('taux_mensuel','0.03'),
  ('amortissement','constant'), ('epargne_prealable','0.05'),
  ('apport_reechelonnement','0.10')
) AS kv(key, value)
WHERE t.code = 'PILOT1' AND p.code = 'MCI'
ON CONFLICT (product_id, key) DO NOTHING;

INSERT INTO product_fees (product_id, fee_type, mode, value, imputation)
SELECT p.id, f.fee_type, f.mode, f.value, f.imputation
FROM products p
JOIN tenants t ON t.id = p.tenant_id
CROSS JOIN (VALUES
  ('dossier','forfait',5000,'client'),
  ('assurance','pourcentage',0.01,'client'),
  ('penalite_retard','pourcentage',0.02,'client')
) AS f(fee_type, mode, value, imputation)
WHERE t.code = 'PILOT1' AND p.code = 'MCI'
ON CONFLICT (product_id, fee_type) DO NOTHING;

INSERT INTO products (tenant_id, code, name, type, currencies, status)
SELECT t.id, 'EPG', 'Épargne libre', 'epargne'::product_type, '{XOF}', 'actif'::product_status
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, code) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 7. Clients (4 validés KYC, 2 qualifiés, 1 prospect)
-- ---------------------------------------------------------------------------
INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status, kyc_validated_at, aml_checked_at)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'personne_physique', 'Awa', 'Ndiaye', '+221771111101', 'awa.ndiaye@example.sn',
       'client', 'valide', '2025-12-20 10:00:00+00', '2025-12-20 10:05:00+00'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status, kyc_validated_at, aml_checked_at)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'personne_physique', 'Ibrahima', 'Sow', '+221771111102', 'ibra.sow@example.sn',
       'client', 'valide', '2026-02-10 09:00:00+00', '2026-02-10 09:10:00+00'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status, kyc_validated_at, aml_checked_at)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Thiès'),
       'personne_physique', 'Fatou', 'Diallo', '+221771111103', 'fatou.diallo@example.sn',
       'client', 'valide', '2025-09-01 10:00:00+00', '2025-09-01 10:05:00+00'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status, kyc_validated_at, aml_checked_at)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Thiès'),
       'personne_physique', 'Mamadou', 'Ba', '+221771111104', 'mamadou.ba@example.sn',
       'client', 'valide', '2026-03-15 14:00:00+00', '2026-03-15 14:05:00+00'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'personne_physique', 'Aminata', 'Cissé', '+221771111105', 'aminata.cisse@example.sn',
       'prospect_qualifie', 'pieces_demandees'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'personne_physique', 'Cheikh', 'Fall', '+221771111106', 'cheikh.fall@example.sn',
       'prospect_qualifie', 'a_valider'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

INSERT INTO clients (tenant_id, structure_id, type, first_name, last_name, phone, email, status, kyc_status)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'personne_physique', 'Mariama', 'Sy', '+221771111107', 'mariama.sy@example.sn',
       'prospect', 'a_valider'
FROM tenants t WHERE t.code = 'PILOT1'
ON CONFLICT (tenant_id, phone) DO NOTHING;

-- Pièces KYC (CNI validées) + décisions KYC tracées (DG)
INSERT INTO client_documents (client_id, document_type, storage_ref, valid_until, status, created_by)
SELECT c.id, 'cni', 'seed://cni/' || lower(replace(c.first_name, ' ', '')) || '-' || lower(replace(c.last_name, ' ', '')) || '.png',
       '2031-01-01', 'valide',
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'dg@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone IN ('+221771111101','+221771111102','+221771111103','+221771111104')
  AND NOT EXISTS (
    SELECT 1 FROM client_documents d
    WHERE d.client_id = c.id AND d.document_type = 'cni' AND d.status = 'valide'
  );

INSERT INTO kyc_checks (client_id, checked_by, decision, motif, aml_status)
SELECT c.id,
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'dg@soleil.imf'),
       'valide', 'Pièce CNI vérifiée — recette pilote', 'ok'
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone IN ('+221771111101','+221771111102','+221771111103','+221771111104')
  AND NOT EXISTS (
    SELECT 1 FROM kyc_checks k WHERE k.client_id = c.id AND k.decision = 'valide'
  );

-- ---------------------------------------------------------------------------
-- 8. Demandes de crédit (une approuvée — Awa, une en évaluation — Ibrahima)
-- ---------------------------------------------------------------------------
INSERT INTO loan_applications (client_id, product_id, amount_requested, duration, status, pre_qualification, consent_version, consent_at, submitted_at, created_by)
SELECT c.id, p.id, 500000, 12, 'approuvee',
       '{"rnd":0.32,"endettement":0.18,"indicatif":true}'::jsonb,
       'v1', '2026-01-02 10:00:00+00', '2026-01-03 09:30:00+00',
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'agent@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111101' AND p.code = 'MCI'
  AND NOT EXISTS (
    SELECT 1 FROM loan_applications la
    JOIN clients cl ON cl.id = la.client_id
    WHERE cl.phone = c.phone AND la.status = 'approuvee'
  );

INSERT INTO loan_applications (client_id, product_id, amount_requested, duration, status, pre_qualification, consent_version, consent_at, submitted_at, created_by)
SELECT c.id, p.id, 300000, 6, 'en_evaluation',
       '{"rnd":0.41,"endettement":0.25,"indicatif":true}'::jsonb,
       'v1', '2026-02-18 11:00:00+00', '2026-02-20 10:00:00+00',
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'agent@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111102' AND p.code = 'MCI'
  AND NOT EXISTS (
    SELECT 1 FROM loan_applications la
    JOIN clients cl ON cl.id = la.client_id
    WHERE cl.phone = c.phone AND la.status = 'en_evaluation'
  );

INSERT INTO application_decisions (application_id, decided_by, approved_by, decision, decided_at)
SELECT la.id,
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'dg@soleil.imf'),
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'agent@soleil.imf'),
       'approuvee', '2026-01-04 09:00:00+00'
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN loan_applications la ON la.client_id = c.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111101' AND la.status = 'approuvee'
  AND NOT EXISTS (
    SELECT 1 FROM application_decisions ad WHERE ad.application_id = la.id
  );

-- ---------------------------------------------------------------------------
-- 9. Contrats + échéanciers (taux 3 %/mois dégressif, amortissement constant)
-- ---------------------------------------------------------------------------
-- Contrat 1 — Awa Ndiaye : 500 000 FCFA / 12 mois, sain (7 échéances payées)
INSERT INTO contracts (tenant_id, client_id, product_id, structure_id, contract_no, type, status, amount, currency, interest_rate, params_snapshot, issued_at, maturity_date, approved_by, created_by)
SELECT t.id, c.id, p.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'PILOT1-000001', 'credit', 'actif', 500000, 'XOF', 0.03,
       '{"taux_mensuel":0.03,"amortissement":"constant","duree":12}'::jsonb,
       '2026-01-05', '2027-01-05',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'dg@soleil.imf'),
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'dg@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111101' AND p.code = 'MCI'
ON CONFLICT (tenant_id, contract_no) DO NOTHING;

-- Contrat 2 — Ibrahima Sow : 300 000 FCFA / 6 mois, 1 échéance impayée
INSERT INTO contracts (tenant_id, client_id, product_id, structure_id, contract_no, type, status, amount, currency, interest_rate, params_snapshot, issued_at, maturity_date, approved_by, created_by)
SELECT t.id, c.id, p.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'PILOT1-000002', 'credit', 'actif', 300000, 'XOF', 0.03,
       '{"taux_mensuel":0.03,"amortissement":"constant","duree":6}'::jsonb,
       '2026-03-10', '2026-09-10',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'dg@soleil.imf'),
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'dg@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111102' AND p.code = 'MCI'
ON CONFLICT (tenant_id, contract_no) DO NOTHING;

-- Contrat 3 — Fatou Diallo : 200 000 FCFA / 4 mois, soldé
INSERT INTO contracts (tenant_id, client_id, product_id, structure_id, contract_no, type, status, amount, currency, interest_rate, params_snapshot, issued_at, maturity_date, approved_by, created_by)
SELECT t.id, c.id, p.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Thiès'),
       'PILOT1-000003', 'credit', 'solde', 200000, 'XOF', 0.03,
       '{"taux_mensuel":0.03,"amortissement":"constant","duree":4}'::jsonb,
       '2025-09-15', '2026-01-15',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'dg@soleil.imf'),
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'dg@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111103' AND p.code = 'MCI'
ON CONFLICT (tenant_id, contract_no) DO NOTHING;

-- Échéanciers initiaux
INSERT INTO loan_schedules (contract_id, type, generated_by)
SELECT c.id, 'initial',
       (SELECT u.id FROM tenants t JOIN users u ON u.tenant_id = t.id WHERE t.code = 'PILOT1' AND u.email = 'dg@soleil.imf')
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.contract_no IN ('PILOT1-000001','PILOT1-000002','PILOT1-000003')
  AND NOT EXISTS (
    SELECT 1 FROM loan_schedules s WHERE s.contract_id = c.id AND s.type = 'initial'
  );

-- Échéances du contrat 1 (m1→m7 payées, m8→m12 à venir)
INSERT INTO installments (tenant_id, schedule_id, due_date, principal, interest, fees, total, status, paid_amount, paid_at)
SELECT t.id, s.id, v.due_date::date, v.principal, v.interest, 0, v.total, v.status::installment_status, v.paid_amount, v.paid_at::timestamptz
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
JOIN loan_schedules s ON s.contract_id = c.id AND s.type = 'initial'
CROSS JOIN (VALUES
  ('2026-02-05', 41666.67, 15000.00, 56666.67, 'payee',    56666.67, '2026-02-05 10:30:00+00'),
  ('2026-03-05', 41666.67, 13750.00, 55416.67, 'payee',    55416.67, '2026-03-05 09:45:00+00'),
  ('2026-04-05', 41666.67, 12500.00, 54166.67, 'payee',    54166.67, '2026-04-06 11:00:00+00'),
  ('2026-05-05', 41666.67, 11250.00, 52916.67, 'payee',    52916.67, '2026-05-05 10:00:00+00'),
  ('2026-06-05', 41666.67, 10000.00, 51666.67, 'payee',    51666.67, '2026-06-05 15:20:00+00'),
  ('2026-07-05', 41666.67,  8750.00, 50416.67, 'payee',    50416.67, '2026-07-06 09:30:00+00'),
  ('2026-08-05', 41666.67,  7500.00, 49166.67, 'payee',    49166.67, '2026-08-05 11:15:00+00'),
  ('2026-09-05', 41666.67,  6250.00, 47916.67, 'a_venir',  0,        NULL),
  ('2026-10-05', 41666.67,  5000.00, 46666.67, 'a_venir',  0,        NULL),
  ('2026-11-05', 41666.67,  3750.00, 45416.67, 'a_venir',  0,        NULL),
  ('2026-12-05', 41666.67,  2500.00, 44166.67, 'a_venir',  0,        NULL),
  ('2027-01-05', 41666.67,  1250.00, 42916.67, 'a_venir',  0,        NULL)
) AS v(due_date, principal, interest, total, status, paid_amount, paid_at)
WHERE t.code = 'PILOT1' AND c.contract_no = 'PILOT1-000001'
  AND NOT EXISTS (
    SELECT 1 FROM installments i
    JOIN loan_schedules s2 ON s2.id = i.schedule_id
    JOIN contracts c2 ON c2.id = s2.contract_id
    WHERE c2.contract_no = c.contract_no AND i.due_date = v.due_date::date
  );

-- Échéances du contrat 2 (m1→m3 payées, m4 impayée, m5→m6 à venir)
INSERT INTO installments (tenant_id, schedule_id, due_date, principal, interest, fees, total, status, paid_amount, paid_at)
SELECT t.id, s.id, v.due_date::date, v.principal, v.interest, 0, v.total, v.status::installment_status, v.paid_amount, v.paid_at::timestamptz
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
JOIN loan_schedules s ON s.contract_id = c.id AND s.type = 'initial'
CROSS JOIN (VALUES
  ('2026-04-10', 50000.00,  9000.00, 59000.00, 'payee',   59000.00, '2026-04-10 10:00:00+00'),
  ('2026-05-10', 50000.00,  7500.00, 57500.00, 'payee',   57500.00, '2026-05-11 09:30:00+00'),
  ('2026-06-10', 50000.00,  6000.00, 56000.00, 'payee',   56000.00, '2026-06-10 14:00:00+00'),
  ('2026-07-10', 50000.00,  4500.00, 54500.00, 'impayee', 0,        NULL),
  ('2026-08-10', 50000.00,  3000.00, 53000.00, 'a_venir', 0,        NULL),
  ('2026-09-10', 50000.00,  1500.00, 51500.00, 'a_venir', 0,        NULL)
) AS v(due_date, principal, interest, total, status, paid_amount, paid_at)
WHERE t.code = 'PILOT1' AND c.contract_no = 'PILOT1-000002'
  AND NOT EXISTS (
    SELECT 1 FROM installments i
    JOIN loan_schedules s2 ON s2.id = i.schedule_id
    JOIN contracts c2 ON c2.id = s2.contract_id
    WHERE c2.contract_no = c.contract_no AND i.due_date = v.due_date::date
  );

-- Échéances du contrat 3 (soldé)
INSERT INTO installments (tenant_id, schedule_id, due_date, principal, interest, fees, total, status, paid_amount, paid_at)
SELECT t.id, s.id, v.due_date::date, v.principal, v.interest, 0, v.total, v.status::installment_status, v.paid_amount, v.paid_at::timestamptz
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
JOIN loan_schedules s ON s.contract_id = c.id AND s.type = 'initial'
CROSS JOIN (VALUES
  ('2025-10-15', 50000.00, 6000.00, 56000.00, 'payee', 56000.00, '2025-10-15 10:00:00+00'),
  ('2025-11-15', 50000.00, 4500.00, 54500.00, 'payee', 54500.00, '2025-11-17 09:30:00+00'),
  ('2025-12-15', 50000.00, 3000.00, 53000.00, 'payee', 53000.00, '2025-12-15 14:00:00+00'),
  ('2026-01-15', 50000.00, 1500.00, 51500.00, 'payee', 51500.00, '2026-01-15 11:00:00+00')
) AS v(due_date, principal, interest, total, status, paid_amount, paid_at)
WHERE t.code = 'PILOT1' AND c.contract_no = 'PILOT1-000003'
  AND NOT EXISTS (
    SELECT 1 FROM installments i
    JOIN loan_schedules s2 ON s2.id = i.schedule_id
    JOIN contracts c2 ON c2.id = s2.contract_id
    WHERE c2.contract_no = c.contract_no AND i.due_date = v.due_date::date
  );

-- ---------------------------------------------------------------------------
-- 10. Historique de remboursements (contrat 1 : guichet + mobile money ; contrat 2 : guichet)
-- ---------------------------------------------------------------------------
INSERT INTO repayments (contract_id, installment_id, amount, currency, channel, excess_allocation, late_interest, receipt_ref, created_by)
SELECT c.id, i.id, v.amount, 'XOF', v.channel::repayment_channel, 'echeances_suivantes', 0, v.receipt_ref,
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
JOIN loan_schedules s ON s.contract_id = c.id AND s.type = 'initial'
JOIN installments i ON i.schedule_id = s.id
CROSS JOIN (VALUES
  ('2026-06-05', 51666.67, 'guichet', 'R-2026-0001'),
  ('2026-07-06', 50416.67, 'guichet', 'R-2026-0002'),
  ('2026-08-05', 49166.67, 'mobile_money', 'R-2026-0003')
) AS v(due_date, amount, channel, receipt_ref)
WHERE t.code = 'PILOT1' AND c.contract_no = 'PILOT1-000001' AND i.due_date = v.due_date::date
  AND NOT EXISTS (SELECT 1 FROM repayments r WHERE r.receipt_ref = v.receipt_ref);

INSERT INTO repayments (contract_id, installment_id, amount, currency, channel, excess_allocation, late_interest, receipt_ref, created_by)
SELECT c.id, i.id, 56000.00, 'XOF', 'guichet', 'echeances_suivantes', 0, 'R-2026-0004',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier.dakar@soleil.imf')
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
JOIN loan_schedules s ON s.contract_id = c.id AND s.type = 'initial'
JOIN installments i ON i.schedule_id = s.id
WHERE t.code = 'PILOT1' AND c.contract_no = 'PILOT1-000002' AND i.due_date = '2026-06-10'
  AND NOT EXISTS (SELECT 1 FROM repayments r WHERE r.receipt_ref = 'R-2026-0004');

-- ---------------------------------------------------------------------------
-- 11. Arriérés (contrat 2 — échéance du 10/07/2026 impayée, plan J+30 → contentieux)
-- ---------------------------------------------------------------------------
INSERT INTO arrears (tenant_id, contract_id, installment_id, due_date, days_overdue, status, collection_score, next_action, next_action_due)
SELECT t.id, c.id, i.id, i.due_date, 33, 'douteuse', 45, 'contentieux', '2026-08-12'
FROM tenants t
JOIN contracts c ON c.tenant_id = t.id
JOIN loan_schedules s ON s.contract_id = c.id AND s.type = 'initial'
JOIN installments i ON i.schedule_id = s.id
WHERE t.code = 'PILOT1' AND c.contract_no = 'PILOT1-000002' AND i.due_date = '2026-07-10'
ON CONFLICT (installment_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 12. Épargne (comptes + dépôts)
-- ---------------------------------------------------------------------------
INSERT INTO savings_accounts (tenant_id, client_id, product_id, account_no, balance, blocked_amount, interest_rate, status)
SELECT t.id, c.id, p.id, 'PIL1-EPG-0001', 125000, 0, 0.02, 'actif'
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111101' AND p.code = 'EPG'
ON CONFLICT (tenant_id, account_no) DO NOTHING;

INSERT INTO savings_accounts (tenant_id, client_id, product_id, account_no, balance, blocked_amount, interest_rate, status)
SELECT t.id, c.id, p.id, 'PIL1-EPG-0002', 45000, 0, 0.02, 'actif'
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN products p ON p.tenant_id = t.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111103' AND p.code = 'EPG'
ON CONFLICT (tenant_id, account_no) DO NOTHING;

INSERT INTO savings_transactions (account_id, type, amount, channel, receipt_ref, preavis_ok, created_by)
SELECT a.id, 'depot', 50000, 'guichet', 'D-2026-0001', false,
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN savings_accounts a ON a.client_id = c.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111101' AND a.account_no = 'PIL1-EPG-0001'
  AND NOT EXISTS (SELECT 1 FROM savings_transactions st WHERE st.receipt_ref = 'D-2026-0001');

INSERT INTO savings_transactions (account_id, type, amount, channel, receipt_ref, preavis_ok, created_by)
SELECT a.id, 'depot', 75000, 'guichet', 'D-2026-0002', false,
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN savings_accounts a ON a.client_id = c.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111101' AND a.account_no = 'PIL1-EPG-0001'
  AND NOT EXISTS (SELECT 1 FROM savings_transactions st WHERE st.receipt_ref = 'D-2026-0002');

INSERT INTO savings_transactions (account_id, type, amount, channel, receipt_ref, preavis_ok, created_by)
SELECT a.id, 'depot', 45000, 'guichet', 'D-2026-0003', false,
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN clients c ON c.tenant_id = t.id
JOIN savings_accounts a ON a.client_id = c.id
WHERE t.code = 'PILOT1' AND c.phone = '+221771111103' AND a.account_no = 'PIL1-EPG-0002'
  AND NOT EXISTS (SELECT 1 FROM savings_transactions st WHERE st.receipt_ref = 'D-2026-0003');

-- ---------------------------------------------------------------------------
-- 13. Caisse (registres + opérations du jour)
-- ---------------------------------------------------------------------------
INSERT INTO cash_registers (tenant_id, structure_id, type, name, currencies, fund_floor, cash_cap, op_cap, responsible_id, status)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Siège — Dakar Plateau'),
       'principale', 'Caisse principale — Siège', '{XOF}', 100000, 3000000, 250000,
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf'),
       'ouverte'
FROM tenants t WHERE t.code = 'PILOT1'
  AND NOT EXISTS (SELECT 1 FROM cash_registers cr WHERE cr.tenant_id = t.id AND cr.name = 'Caisse principale — Siège');

INSERT INTO cash_registers (tenant_id, structure_id, type, name, currencies, fund_floor, cash_cap, op_cap, responsible_id, status)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Dakar — Médina'),
       'agence', 'Caisse Agence Dakar', '{XOF}', 50000, 1500000, 250000,
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier.dakar@soleil.imf'),
       'ouverte'
FROM tenants t WHERE t.code = 'PILOT1'
  AND NOT EXISTS (SELECT 1 FROM cash_registers cr WHERE cr.tenant_id = t.id AND cr.name = 'Caisse Agence Dakar');

INSERT INTO cash_registers (tenant_id, structure_id, type, name, currencies, fund_floor, cash_cap, op_cap, status)
SELECT t.id,
       (SELECT s.id FROM structures s WHERE s.tenant_id = t.id AND s.name = 'Agence Thiès'),
       'agence', 'Caisse Agence Thiès', '{XOF}', 50000, 1000000, 200000, 'fermee'
FROM tenants t WHERE t.code = 'PILOT1'
  AND NOT EXISTS (SELECT 1 FROM cash_registers cr WHERE cr.tenant_id = t.id AND cr.name = 'Caisse Agence Thiès');

-- Opérations du 12/08/2026 — Caisse principale Siège
INSERT INTO cash_operations (tenant_id, register_id, operation_date, type, category, amount, currency, exchange_rate, status, receipt_no, sync_status, created_by)
SELECT t.id, cr.id, '2026-08-12', 'retrait_banque', 'autre', 500000, 'XOF', 1, 'validee', '0001', 'confirme',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN cash_registers cr ON cr.tenant_id = t.id
WHERE t.code = 'PILOT1' AND cr.name = 'Caisse principale — Siège'
ON CONFLICT (tenant_id, register_id, operation_date, receipt_no) DO NOTHING;

INSERT INTO cash_operations (tenant_id, register_id, operation_date, type, category, amount, currency, exchange_rate, client_id, contract_id, status, receipt_no, sync_status, created_by)
SELECT t.id, cr.id, '2026-08-12', 'encaissement', 'echeance', 49166.67, 'XOF', 1, c.id, ct.id, 'validee', '0002', 'confirme',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN cash_registers cr ON cr.tenant_id = t.id
JOIN clients c ON c.tenant_id = t.id
JOIN contracts ct ON ct.tenant_id = t.id
WHERE t.code = 'PILOT1' AND cr.name = 'Caisse principale — Siège'
  AND c.phone = '+221771111101' AND ct.contract_no = 'PILOT1-000001'
ON CONFLICT (tenant_id, register_id, operation_date, receipt_no) DO NOTHING;

INSERT INTO cash_operations (tenant_id, register_id, operation_date, type, category, amount, currency, exchange_rate, client_id, account_id, status, receipt_no, sync_status, created_by)
SELECT t.id, cr.id, '2026-08-12', 'encaissement', 'epargne', 75000, 'XOF', 1, c.id, a.id, 'validee', '0003', 'confirme',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier@soleil.imf')
FROM tenants t
JOIN cash_registers cr ON cr.tenant_id = t.id
JOIN clients c ON c.tenant_id = t.id
JOIN savings_accounts a ON a.client_id = c.id
WHERE t.code = 'PILOT1' AND cr.name = 'Caisse principale — Siège'
  AND c.phone = '+221771111101' AND a.account_no = 'PIL1-EPG-0001'
ON CONFLICT (tenant_id, register_id, operation_date, receipt_no) DO NOTHING;

-- Opérations du 12/08/2026 — Caisse Agence Dakar
INSERT INTO cash_operations (tenant_id, register_id, operation_date, type, category, amount, currency, exchange_rate, client_id, contract_id, status, receipt_no, sync_status, created_by)
SELECT t.id, cr.id, '2026-08-12', 'encaissement', 'echeance', 56000, 'XOF', 1, c.id, ct.id, 'validee', '0001', 'confirme',
       (SELECT u.id FROM tenants t2 JOIN users u ON u.tenant_id = t2.id WHERE t2.code = 'PILOT1' AND u.email = 'caissier.dakar@soleil.imf')
FROM tenants t
JOIN cash_registers cr ON cr.tenant_id = t.id
JOIN clients c ON c.tenant_id = t.id
JOIN contracts ct ON ct.tenant_id = t.id
WHERE t.code = 'PILOT1' AND cr.name = 'Caisse Agence Dakar'
  AND c.phone = '+221771111102' AND ct.contract_no = 'PILOT1-000002'
ON CONFLICT (tenant_id, register_id, operation_date, receipt_no) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 14. Templates de notifications (copiés depuis le tenant DEMO)
-- ---------------------------------------------------------------------------
INSERT INTO notification_templates (tenant_id, code, channel, body, variables)
SELECT p.id, nt.code, nt.channel, nt.body, nt.variables
FROM tenants p
JOIN tenants d ON d.code = 'DEMO'
JOIN notification_templates nt ON nt.tenant_id = d.id
WHERE p.code = 'PILOT1'
ON CONFLICT (tenant_id, code) DO NOTHING;
