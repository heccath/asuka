-- BUG B29 (campagne de recette) : `sync_queue` ne portait aucune colonne
-- identifiant l'auteur d'une opération — `pull()` filtrait les reçus en
-- attente par le seul `device_id` (chaîne arbitraire fournie par le client,
-- jamais vérifiée), ce qui permettait à n'importe quel acteur authentifié
-- de lire les reçus d'un AUTRE acteur en connaissant/devinant son
-- `device_id`. `created_by` permet désormais de filtrer par appareil ET
-- par auteur réel, conjointement.
ALTER TABLE sync_queue ADD COLUMN created_by uuid REFERENCES users(id);
CREATE INDEX idx_sync_queue_created_by ON sync_queue (created_by);
