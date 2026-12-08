-- =============================================================================
-- Migration 0102 — Capital restant dû dans le portefeuille client (DEC-A14)
-- -----------------------------------------------------------------------------
-- BUG CORRIGÉ (anomalie de recette A14) : app_client_portfolio (migration
-- 0023) renvoyait `amount` (le montant initial du contrat) comme seule donnée
-- de montant par contrat. L'espace client l'affichait sous « Encours de
-- crédit » : après un remboursement, le chiffre ne bougeait jamais (toujours
-- 500 000 F, au lieu du capital restant dû réel).
--
-- CORRECTIF : on ajoute `capitalOutstanding`, calculé à partir des échéances
-- avec la RÈGLE D'IMPUTATION intérêts d'abord (DEC-A13, cohérente avec
-- apps/api/src/common/repayment-allocation.ts) :
--   - le montant déjà réglé sur une échéance (paid_amount) couvre d'abord les
--     intérêts de l'échéance, puis les frais, et seulement le reste réduit
--     le capital ;
--   - le capital restant dû de l'échéance = principal − capital_couvert ;
--   - le capital restant dû du contrat = somme sur ses échéances.
-- Pour un contrat sans échéancier généré (`loan_schedules` vide), on replie
-- sur `amount` (comportement précédent, raisonnable par défaut).
--
-- Cette fonction est SECURITY DEFINER et appelée par le portail client
-- (apps/api/src/client-portal/*) : elle ne doit renvoyer que ce que le client
-- a le droit de voir (déjà le cas, p_client_id est le seul filtre).
-- =============================================================================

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
