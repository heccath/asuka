-- RGPD portabilité (phase 6, fin-A4c) : export des données personnelles du
-- client, accessible depuis son propre espace self-service
-- (GET /api/v1/client/me/export). `app_client_portfolio` (0102) ne couvre que
-- le portefeuille financier (contrats/épargne) — ici on ajoute le profil, le
-- consentement et l'historique KYC, données personnelles au sens RGPD que
-- `app_client_portfolio` ne renvoie pas.
CREATE OR REPLACE FUNCTION app_client_export(p_client_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'profile', (SELECT jsonb_build_object(
        'id', c.id, 'firstName', c.first_name, 'lastName', c.last_name,
        'legalName', c.legal_name, 'phone', c.phone, 'email', c.email,
        'status', c.status, 'kycStatus', c.kyc_status,
        'kycValidatedAt', c.kyc_validated_at, 'onboardingChannel', c.onboarding_channel,
        'relationshipEnd', c.relationship_end, 'createdAt', c.created_at
      )
      FROM clients c WHERE c.id = p_client_id),
    'consents', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'purpose', cc.purpose, 'legalBasis', cc.legal_basis,
        'version', cc.version, 'grantedAt', cc.created_at
      ) ORDER BY cc.created_at), '[]'::jsonb)
      FROM client_consents cc WHERE cc.client_id = p_client_id),
    'documents', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'documentType', cd.document_type, 'status', cd.status,
        'validUntil', cd.valid_until, 'createdAt', cd.created_at
      ) ORDER BY cd.created_at), '[]'::jsonb)
      FROM client_documents cd WHERE cd.client_id = p_client_id),
    'kycHistory', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'decision', kc.decision, 'motif', kc.motif,
        'amlStatus', kc.aml_status, 'decisionAt', kc.decision_at
      ) ORDER BY kc.decision_at), '[]'::jsonb)
      FROM kyc_checks kc WHERE kc.client_id = p_client_id),
    'portfolio', app_client_portfolio(p_client_id)
  )
$$;

GRANT EXECUTE ON FUNCTION app_client_export(uuid) TO asuka_app;
