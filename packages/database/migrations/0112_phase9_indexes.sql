-- Phase 9 (fin-F3, performance) : index manquants sur les colonnes
-- réellement filtrées/ordonnées par les listes du back-office — constat
-- confirmé par audit (aucun de ces index n'existait, les requêtes
-- correspondantes faisaient un scan complet de la table) :
--   - clients : listClients/listProspects filtrent par status, le tri de
--     l'écran se fait par created_at ;
--   - contracts : listContracts/listArrears filtrent par client_id et
--     structure_id, et par status (contrats actifs vs clôturés) ;
--   - installments : collections/service.ts et credits/service.ts filtrent
--     WHERE status <> 'payee' ORDER BY due_date (scan impayés) ;
--   - repayments : listées/jointes par contract_id (aucun index existant
--     hors la contrainte d'idempotence hors-ligne sur client_uuid).
CREATE INDEX IF NOT EXISTS idx_clients_status ON clients (status);
CREATE INDEX IF NOT EXISTS idx_clients_created_at ON clients (created_at);

CREATE INDEX IF NOT EXISTS idx_contracts_client ON contracts (client_id);
CREATE INDEX IF NOT EXISTS idx_contracts_structure ON contracts (structure_id);
CREATE INDEX IF NOT EXISTS idx_contracts_status ON contracts (status);

CREATE INDEX IF NOT EXISTS idx_installments_status_due ON installments (status, due_date);

CREATE INDEX IF NOT EXISTS idx_repayments_contract ON repayments (contract_id);
