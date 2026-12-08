-- =============================================================================
-- Migration 0104 : sous-utilisateurs — rattachement par responsable (phase 4,
-- fin-C1 plan-finalisation.md)
--
-- CONSTAT (plan-finalisation.md, Phase C) : seules les agences
-- (`structures.parent_id`) et les rôles (`roles.parent_id`) ont une
-- hiérarchie. Un utilisateur n'est rattaché à aucun autre utilisateur — un
-- chef d'agence ne peut pas administrer « ses » caissiers et agents comme un
-- ensemble délégué.
--
-- `users.manager_id` : auto-référence (même principe que `structures.parent_id`
-- et `roles.parent_id`). Contrairement à ces deux-là, le produit exige que le
-- cycle soit REFUSÉ EN BASE (pas seulement ignoré à la lecture par une CTE
-- récursive, comme le fait `app_user_permissions` pour les rôles) : un
-- trigger BEFORE INSERT/UPDATE remonte la chaîne et lève une exception en cas
-- de cycle ou de profondeur excessive.
-- =============================================================================

ALTER TABLE users ADD COLUMN IF NOT EXISTS manager_id UUID REFERENCES users(id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_manager_not_self'
  ) THEN
    ALTER TABLE users
      ADD CONSTRAINT users_manager_not_self CHECK (manager_id IS NULL OR manager_id <> id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_manager ON users (manager_id);

-- ---------------------------------------------------------------------------
-- Garde anti-cycle + profondeur maximale (6 niveaux : largement au-dessus de
-- toute hiérarchie réelle d'IMF — siège → agence → chef d'agence → équipe —
-- qui tient en 3 à 4 niveaux).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_users_manager_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  current_id UUID;
  depth INT := 0;
  max_depth CONSTANT INT := 6;
BEGIN
  IF NEW.manager_id IS NULL THEN
    RETURN NEW;
  END IF;

  current_id := NEW.manager_id;
  WHILE current_id IS NOT NULL LOOP
    depth := depth + 1;
    IF current_id = NEW.id THEN
      RAISE EXCEPTION
        'Cycle de rattachement détecté : % ne peut pas être, directement ou indirectement, son propre responsable.',
        NEW.id;
    END IF;
    IF depth > max_depth THEN
      RAISE EXCEPTION
        'Profondeur de rattachement maximale (%) dépassée pour %.', max_depth, NEW.id;
    END IF;
    SELECT u.manager_id INTO current_id FROM users u WHERE u.id = current_id;
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_manager_guard ON users;
CREATE TRIGGER trg_users_manager_guard
  BEFORE INSERT OR UPDATE OF manager_id ON users
  FOR EACH ROW
  EXECUTE FUNCTION app_users_manager_guard();

-- ---------------------------------------------------------------------------
-- app_user_team(p_manager_id) : équipe d'un responsable — directs ET
-- indirects (sous-utilisateurs de ses sous-utilisateurs), pour l'écran
-- d'équipe (fin-C3) et les réaffectations en lot (fin-C4). SECURITY DEFINER
-- comme app_user_permissions (migration 0007) : la lecture de la chaîne de
-- rattachement ne doit pas être limitée par le RLS de l'appelant — c'est
-- l'identité transmise en paramètre qui porte le périmètre.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_user_team(p_manager_id uuid)
RETURNS TABLE (user_id uuid, depth int)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH RECURSIVE team AS (
    SELECT u.id AS user_id, 1 AS depth, ARRAY[u.id] AS path
      FROM users u
     WHERE u.manager_id = p_manager_id
    UNION ALL
    SELECT u.id, t.depth + 1, t.path || u.id
      FROM users u
      JOIN team t ON u.manager_id = t.user_id
     WHERE NOT u.id = ANY(t.path)
  )
  SELECT user_id, depth FROM team;
$$;
