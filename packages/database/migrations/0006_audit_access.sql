-- =============================================================================
-- asuka — Migration 0006_audit_access : couche d'accès & audit (SP2-T1)
-- Références : database-schema.md §11.4 (audit_log), security.md §3 (audit
-- trail inmodifiable), backlog SP2-T1 (« audit_log alimenté, aucun UPDATE/DELETE
-- possible dessus »), multi-tenant.md §7 (scopage par structure, migration 0005).
--
-- 1. audit_log.structure_id : les requêtes d'audit deviennent scopées par
--    structure (0005) — une agence consulte l'audit de son sous-arbre ;
-- 2. app_set_current_user / app_current_user : acteur courant (posé par le
--    middleware à partir du jeton — req.auth.sub) ;
-- 3. app_audit étendu : structure_id + before/after JSONB (les appels existants
--    à 6 arguments restent valides grâce aux DEFAULT) ;
-- 4. RLS audit_log : tenant + structure (les lignes sans structure restent
--    visibles — actions plateforme) ;
-- 5. Immutabilité : trigger BEFORE UPDATE OR DELETE → RAISE EXCEPTION, sauf
--    mode maintenance (app.audit_maintenance = 'on') réservé aux recettes :
--    asuka_app n'a de toute façon NI UPDATE NI DELETE sur audit_log (0002).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. structure_id + index de consultation
-- ---------------------------------------------------------------------------
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS structure_id UUID REFERENCES structures(id);
CREATE INDEX IF NOT EXISTS idx_audit_log_tenant_created ON audit_log (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_structure_created ON audit_log (structure_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 2. Acteur courant (dérivé du jeton par le middleware tenant)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_set_current_user(p_user_id uuid)
RETURNS void
LANGUAGE sql
AS $$
  -- true = portée transaction : oublié à la fin de la transaction
  SELECT set_config('app.user_id', p_user_id::text, true);
$$;

CREATE OR REPLACE FUNCTION app_current_user()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid;
$$;

-- ---------------------------------------------------------------------------
-- 3. app_audit étendu : structure + avant/après (JSONB)
--    La signature passe de 6 à 9 arguments — les 3 nouveaux sont optionnels.
--    DROP d'abord : PostgreSQL interdit de changer la liste d'arguments d'une
--    fonction existante via CREATE OR REPLACE (créerait une surcharge).
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS app_audit(uuid, uuid, varchar, varchar, uuid, text);
CREATE OR REPLACE FUNCTION app_audit(
  p_tenant_id    uuid,
  p_user_id      uuid,
  p_action       varchar,
  p_entity_type  varchar,
  p_entity_id    uuid,
  p_terminal     text,
  p_structure_id uuid DEFAULT NULL,
  p_before       jsonb DEFAULT NULL,
  p_after        jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  INSERT INTO audit_log (tenant_id, structure_id, user_id, action, entity_type, entity_id, before, after, terminal)
  VALUES (p_tenant_id, p_structure_id, p_user_id, p_action, p_entity_type, p_entity_id, p_before, p_after, p_terminal);
$$;

-- ---------------------------------------------------------------------------
-- 4. RLS : tenant + structure (les lignes sans structure restent visibles)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS tenant_isolation ON audit_log;
CREATE POLICY tenant_isolation ON audit_log
  USING (tenant_id = app_current_tenant()
         AND (app_current_structure() IS NULL
              OR structure_id IS NULL
              OR structure_id = ANY(app_visible_structures())))
  WITH CHECK (tenant_id = app_current_tenant()
              AND (app_current_structure() IS NULL
                   OR structure_id IS NULL
                   OR structure_id = ANY(app_visible_structures())));

-- ---------------------------------------------------------------------------
-- 5. Immutabilité : UPDATE/DELETE interdits (DoD SP2-T1), sauf maintenance
--    Le flag de session app.audit_maintenance ne cède le passage que pour les
--    recettes (nettoyage des données de test) : asuka_app ne possède pas les
--    privilèges UPDATE/DELETE (0002) — le flag seul ne lui donne AUCUN droit.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION audit_log_immutable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('app.audit_maintenance', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  RAISE EXCEPTION 'audit_log est en écriture seule (security.md §3) : UPDATE/DELETE interdit';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON audit_log;
CREATE TRIGGER trg_audit_log_immutable
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();

-- =============================================================================
-- NOTES
--  * L'audit est ÉCRIT par app_audit (SECURITY DEFINER, propriétaire = rôle de
--    migration) : l'INSERT reste possible malgré la REVOKE et le trigger ne
--    bloque que UPDATE/DELETE.
--  * Les entrées hors tenant (auth.login_failed pré-tenant, tenant_id NULL)
--    restent invisibles via RLS (policy tenant) — comportement inchangé.
--  * PERF : index (tenant_id, created_at DESC) et (structure_id, created_at
--    DESC) couvrent les consultations d'audit courantes (flux, filtre structure).
-- =============================================================================
