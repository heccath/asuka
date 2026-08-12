-- =============================================================================
-- Seed 0004 : templates de notifications par défaut (SP2-T4 — notifications.md
-- §3). Idempotent (ON CONFLICT (tenant_id, code) DO NOTHING). Tenant DEMO.
-- Variables : {nom}, {montant}, {date}, {solde}, {agence}, {echeance}…
-- =============================================================================

INSERT INTO notification_templates (tenant_id, code, channel, body, variables)
SELECT t.id, v.code, v.channel, v.body, v.variables
FROM tenants t
CROSS JOIN (VALUES
  ('relance_echeance_j3', 'sms',
   'Bonjour {nom}, votre echeance de {montant} FCFA est due le {date}. Merci de regulariser. {agence}',
   ARRAY['nom','montant','date','agence']),
  ('relance_impaye_j1', 'sms',
   'Bonjour {nom}, votre paiement de {montant} FCFA est en retard. Veuillez regulariser rapidement. {agence}',
   ARRAY['nom','montant','agence']),
  ('recu_echeance', 'sms',
   'Bonjour {nom}, paiement de {montant} FCFA recu. Reste du : {solde} FCFA. Merci.',
   ARRAY['nom','montant','solde']),
  ('statut_demande', 'in_app',
   'Votre demande de credit {montant} FCFA est {statut}.',
   ARRAY['montant','statut']),
  ('alerte_interne_agent', 'in_app',
   'Dossier {client} a traiter : {message}.',
   ARRAY['client','message'])
) AS v(code, channel, body, variables)
WHERE t.code = 'DEMO'
ON CONFLICT (tenant_id, code) DO NOTHING;
