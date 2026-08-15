-- =============================================================================
-- Migration 0023 : espace client (P6/E6 — point-systeme-complet.md)
--
-- 1. client_otps : codes OTP des clients (les clients ne sont PAS des
--    utilisateurs internes — pas de mot de passe, connexion par téléphone) ;
-- 2. app_client_find_by_phone : résolution du client par téléphone
--    (SECURITY DEFINER — la route publique n'a pas de tenant posé) ;
-- 3. app_client_portfolio : portefeuille du client (contrats, échéances,
--    épargne) — SECURITY DEFINER, l'identité est passée en paramètre.
-- =============================================================================

CREATE TABLE IF NOT EXISTS client_otps (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id  UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  purpose    VARCHAR(20) NOT NULL DEFAULT 'client_login',
  code_hash  VARCHAR(64) NOT NULL,
  attempts   SMALLINT NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_otps_client ON client_otps (client_id, purpose, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON client_otps TO asuka_app;

CREATE OR REPLACE FUNCTION app_client_find_by_phone(p_phone varchar)
RETURNS TABLE (id uuid, phone varchar, tenant_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT c.id, c.phone, c.tenant_id FROM clients c
  WHERE c.phone = p_phone AND c.deleted_at IS NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION app_client_portfolio(p_client_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'client', (SELECT jsonb_build_object('id', c.id, 'name', c.last_name, 'phone', c.phone)
               FROM clients c WHERE c.id = p_client_id),
    'contracts', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', ct.id, 'no', ct.contract_no, 'type', ct.type, 'status', ct.status,
        'amount', ct.amount, 'interestRate', ct.interest_rate,
        'maturityDate', ct.maturity_date
      ) ORDER BY ct.created_at DESC), '[]'::jsonb)
      FROM contracts ct WHERE ct.client_id = p_client_id AND ct.deleted_at IS NULL),
    'installments', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', i.id, 'contractId', ct2.id, 'dueDate', i.due_date,
        'total', i.total, 'paidAmount', i.paid_amount, 'status', i.status
      ) ORDER BY i.due_date), '[]'::jsonb)
      FROM installments i
      JOIN loan_schedules s ON s.id = i.schedule_id
      JOIN contracts ct2 ON ct2.id = s.contract_id
      WHERE ct2.client_id = p_client_id AND ct2.deleted_at IS NULL),
    'savings', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', sa.id, 'accountNo', sa.account_no, 'balance', sa.balance,
        'blockedAmount', sa.blocked_amount, 'status', sa.status
      )), '[]'::jsonb)
      FROM savings_accounts sa WHERE sa.client_id = p_client_id AND sa.status = 'actif')
  )
$$;

GRANT EXECUTE ON FUNCTION app_client_find_by_phone(varchar) TO asuka_app;
GRANT EXECUTE ON FUNCTION app_client_portfolio(uuid) TO asuka_app;
