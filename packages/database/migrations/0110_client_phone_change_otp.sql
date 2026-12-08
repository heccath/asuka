-- Phase 7 (fin-B8) : modification du profil client avec nouvelle validation
-- OTP pour le numéro de téléphone (identifiant de connexion) — absent avant
-- cette phase (aucune route self-service de modification de profil).
-- `client_otps.target` mémorise le NUMÉRO CIBLE d'un code 'phone_change' :
-- sans lui, confirmer appliquerait le code le plus récent du client à
-- N'IMPORTE QUEL numéro soumis en confirmation, pas seulement celui pour
-- lequel le code a réellement été envoyé.
ALTER TABLE client_otps ADD COLUMN IF NOT EXISTS target VARCHAR(160);
