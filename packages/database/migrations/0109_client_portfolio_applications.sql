-- Phase 7 (fin-B5) : `app_client_portfolio` ne renvoyait que les CONTRATS
-- déjà octroyés — un client ne pouvait pas suivre une demande encore en
-- instruction (brouillon/soumise/en_évaluation/en_comité/approuvée, pas
-- encore convertie en contrat). Ajout de la clé `applications`, qui exclut
-- les demandes déjà rattachées à un contrat (`contracts.application_id`) :
-- celles-ci restent visibles via la clé `contracts` existante, pas doublées
-- ici.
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
    'applications', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', la.id, 'productId', la.product_id, 'status', la.status,
        'amount', la.amount_requested, 'duration', la.duration,
        'submittedAt', la.submitted_at
      ) ORDER BY la.created_at DESC), '[]'::jsonb)
      FROM loan_applications la
      WHERE la.client_id = p_client_id
        AND NOT EXISTS (SELECT 1 FROM contracts ct WHERE ct.application_id = la.id)),
    'contracts', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', ct.id, 'no', ct.contract_no, 'type', ct.type, 'status', ct.status,
        'amount', ct.amount, 'interestRate', ct.interest_rate,
        'maturityDate', ct.maturity_date,
        'capitalOutstanding', COALESCE(co.capital_outstanding, ct.amount)
      ) ORDER BY ct.created_at DESC), '[]'::jsonb)
      FROM contracts ct
      LEFT JOIN LATERAL (
        SELECT SUM(
          i.principal - LEAST(
            -- Capital couvert par paid_amount, intérêts puis frais d'abord.
            GREATEST(i.paid_amount - i.interest - i.fees, 0),
            i.principal
          )
        ) AS capital_outstanding
        FROM installments i
        JOIN loan_schedules s2 ON s2.id = i.schedule_id
        WHERE s2.contract_id = ct.id
      ) co ON true
      WHERE ct.client_id = p_client_id AND ct.deleted_at IS NULL),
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

GRANT EXECUTE ON FUNCTION app_client_portfolio(uuid) TO asuka_app;
