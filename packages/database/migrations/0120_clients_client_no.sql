-- Numero d'identification client (US demande) : un client n'avait aucune
-- reference lisible — seul l'UUID interne (jamais expose) et le telephone
-- l'identifiaient. Meme convention que les contrats (contract_no) et les
-- comptes d'epargne (account_no, sequence savings_account_no_seq,
-- migration 0070) : sequence dediee, format "CL-00000001".
--
-- DEFAULT au niveau base (comme `id` -> gen_random_uuid()) plutot qu'une
-- seule generation applicative : ainsi TOUT INSERT qui omet la colonne
-- (fixtures de test en SQL brut comprises, tres nombreuses) recoit quand
-- meme un numero valide, sans avoir a toucher chacune de ces insertions.
-- Le code applicatif (kyc/service.ts, imports/service.ts) genere malgre
-- tout sa propre valeur explicitement, par lisibilite — le DEFAULT ne sert
-- alors que de filet de securite pour les chemins non prevus ici.
CREATE SEQUENCE IF NOT EXISTS client_no_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE client_no_seq TO asuka_app;

ALTER TABLE clients
  ADD COLUMN client_no varchar(40) NOT NULL
  DEFAULT ('CL-' || lpad(nextval('client_no_seq')::text, 8, '0'));

ALTER TABLE clients ADD CONSTRAINT uq_clients_client_no UNIQUE (client_no);
