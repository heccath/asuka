-- =============================================================================
-- Seed 0006 : plan comptable SYSCOHADA — provisionné pour TOUS les tenants
-- (SP10-T1). Le seed 0001 ne couvrait que « DEMO » ; le postage automatique
-- (Sprint 10-11) exige le plan sur chaque tenant, dont le pilote PILOT1.
-- Idempotent : ON CONFLICT DO NOTHING par (tenant_id, code).
-- =============================================================================

INSERT INTO chart_accounts (tenant_id, code, label, class, type, is_system, is_hidden)
SELECT t.id, c.code, c.label, c.class, c.type::account_class_type, true, false
FROM tenants t
CROSS JOIN (VALUES
  -- Classe 1 — Ressources durables (passif)
  ('101000','Capital social',1,'passif'),
  ('102000','Capital individuel',1,'passif'),
  ('106000','Réserves',1,'passif'),
  ('107000','Report à nouveau',1,'passif'),
  ('108000','Résultat net',1,'passif'),
  ('131000','Subventions d''investissement',1,'passif'),
  ('151000','Provisions réglementées',1,'passif'),
  ('154000','Provisions pour risques et charges',1,'passif'),
  ('161000','Emprunts et dettes assimilées',1,'passif'),
  ('166000','Dettes de location-acquisition',1,'passif'),
  -- Classe 2 — Actif immobilisé
  ('211000','Immobilisations incorporelles',2,'actif'),
  ('213000','Logiciels',2,'actif'),
  ('221000','Terrains',2,'actif'),
  ('231000','Bâtiments',2,'actif'),
  ('241000','Matériel et outillage',2,'actif'),
  ('245000','Mobilier et matériel de bureau',2,'actif'),
  ('246000','Matériel informatique',2,'actif'),
  ('247000','Matériel de transport',2,'actif'),
  ('281000','Amortissements des immobilisations incorporelles',2,'actif'),
  ('283000','Amortissements des immobilisations corporelles',2,'actif'),
  -- Classe 3 — Stocks
  ('311000','Marchandises',3,'actif'),
  ('321000','Matières premières',3,'actif'),
  ('351000','Produits finis',3,'actif'),
  -- Classe 4 — Tiers
  ('410000','Clients',4,'actif'),
  ('411000','Clients — crédits en cours',4,'actif'),
  ('414000','Clients — créances douteuses',4,'actif'),
  ('416000','Clients créditeurs — épargne (dépôts)',4,'passif'),
  ('421000','Personnel — avances et acomptes',4,'actif'),
  ('425000','Personnel — rémunérations dues',4,'passif'),
  ('431000','État — impôts et taxes',4,'passif'),
  ('432000','Organismes de prévoyance sociale',4,'passif'),
  ('441000','Fournisseurs',4,'passif'),
  ('461000','Débiteurs divers',4,'actif'),
  ('471000','Comptes d''attente / transitoires',4,'actif'),
  ('481000','Créances sur établissements financiers',4,'actif'),
  ('491000','Dépréciation des comptes clients',4,'actif'),
  ('495000','Dépréciation des comptes de tiers',4,'actif'),
  -- Classe 5 — Trésorerie
  ('501000','Titres de placement',5,'actif'),
  ('521000','Banques — comptes à vue',5,'actif'),
  ('523000','Banques — comptes à terme',5,'actif'),
  ('531000','Caisse — siège',5,'actif'),
  ('532000','Caisse — agences',5,'actif'),
  ('533000','Caisse — points de service',5,'actif'),
  ('534000','Caisse — mobile (agents)',5,'actif'),
  ('541000','Règlements par virement',5,'actif'),
  ('542000','Règlements par carte',5,'actif'),
  ('543000','Règlements par chèques',5,'actif'),
  ('544000','Règlements par espèces',5,'actif'),
  ('548000','Comptes de transit (dépôts banque non confirmés)',5,'actif'),
  ('561000','Virements de fonds (transferts entre caisses)',5,'actif'),
  ('571000','Comptes de liaison',5,'actif'),
  -- Classe 6 — Charges
  ('601000','Achats de marchandises',6,'charge'),
  ('602000','Achats de matières premières',6,'charge'),
  ('621000','Locations et charges locatives',6,'charge'),
  ('622000','Entretien et réparations',6,'charge'),
  ('623000','Primes d''assurance',6,'charge'),
  ('626000','Publicité, publications',6,'charge'),
  ('628000','Frais de télécommunications',6,'charge'),
  ('631000','Impôts et taxes directs',6,'charge'),
  ('632000','Impôts et taxes indirects',6,'charge'),
  ('641000','Rémunérations du personnel',6,'charge'),
  ('642000','Charges sociales',6,'charge'),
  ('651000','Pertes sur créances clients',6,'charge'),
  ('656000','Autres charges diverses',6,'charge'),
  ('661000','Intérêts servis sur épargne',6,'charge'),
  ('671000','Charges exceptionnelles',6,'charge'),
  ('681000','Dotations aux amortissements',6,'charge'),
  ('691000','Dotations aux provisions (créances)',6,'charge'),
  ('695000','Impôts sur le résultat',6,'charge'),
  -- Classe 7 — Produits
  ('701000','Ventes de marchandises',7,'produit'),
  ('711000','Subventions d''exploitation',7,'produit'),
  ('731000','Produits accessoires',7,'produit'),
  ('751000','Autres produits de gestion courante',7,'produit'),
  ('761000','Intérêts et produits assimilés — crédits',7,'produit'),
  ('762000','Commissions et courtages',7,'produit'),
  ('763000','Frais de dossier et pénalités',7,'produit'),
  ('771000','Produits exceptionnels',7,'produit'),
  ('781000','Reprises sur amortissements',7,'produit'),
  ('791000','Reprises sur provisions',7,'produit'),
  ('799000','Transferts de charges',7,'produit'),
  -- Classe 8 — Résultats hors activités ordinaires
  ('811000','Subventions et dons',8,'produit'),
  ('831000','Résultat hors activités ordinaires',8,'produit'),
  ('851000','Résultat net',8,'passif'),
  -- Classe 9 — Engagements hors bilan
  ('911000','Engagements donnés — cautions données',9,'hors_bilan'),
  ('921000','Engagements reçus — garanties reçues',9,'hors_bilan'),
  ('931000','Contreparties des engagements donnés',9,'hors_bilan'),
  ('941000','Contreparties des engagements reçus',9,'hors_bilan')
) AS c(code, label, class, type)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Compte bancaire par défaut : un compte « Banque principale » par tenant,
-- rattaché au compte SYSCOHADA 521000 (US-O-18 — import de relevés).
INSERT INTO bank_accounts (tenant_id, account_no, bank_name, label, currency, chart_account_id)
SELECT t.id, 'BQ-PRINCIPALE', 'Banque principale', 'Banque — compte principal', t.base_currency, ca.id
FROM tenants t
JOIN chart_accounts ca ON ca.tenant_id = t.id AND ca.code = '521000'
WHERE NOT EXISTS (
  SELECT 1 FROM bank_accounts ba WHERE ba.tenant_id = t.id AND ba.account_no = 'BQ-PRINCIPALE'
);
