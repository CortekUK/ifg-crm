-- Undo 273: back to "everyone in a staff role takes leads".
-- Restores round_robin_next as migration 162 left it, then drops the pool.
DROP TRIGGER IF EXISTS trg_prevent_recruiter_pool_self_change ON profiles;
DROP FUNCTION IF EXISTS public.prevent_recruiter_pool_self_change();

CREATE OR REPLACE FUNCTION round_robin_next(
  p_context_type TEXT,
  p_context_id UUID,
  p_user_ids UUID[]
) RETURNS UUID AS $$
DECLARE
  v_eligible_user_ids UUID[];
  v_last_user_id UUID;
  v_last_index INTEGER;
  v_next_index INTEGER;
  v_next_user_id UUID;
BEGIN
  SELECT array_agg(candidate.user_id ORDER BY candidate.ordinality)
  INTO v_eligible_user_ids
  FROM unnest(p_user_ids) WITH ORDINALITY AS candidate(user_id, ordinality)
  JOIN profiles p ON p.id = candidate.user_id
  WHERE lower(p.email) <> 'superadmin@theinternationalfootballgroup.com';

  IF v_eligible_user_ids IS NULL OR array_length(v_eligible_user_ids, 1) IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT last_assigned_user_id INTO v_last_user_id
  FROM round_robin_cursors
  WHERE context_type = p_context_type AND context_id = p_context_id;

  IF v_last_user_id IS NULL THEN
    v_next_user_id := v_eligible_user_ids[1];
  ELSE
    v_last_index := array_position(v_eligible_user_ids, v_last_user_id);
    IF v_last_index IS NULL THEN
      v_next_index := 1;
    ELSE
      v_next_index := v_last_index + 1;
      IF v_next_index > array_length(v_eligible_user_ids, 1) THEN
        v_next_index := 1;
      END IF;
    END IF;
    v_next_user_id := v_eligible_user_ids[v_next_index];
  END IF;

  INSERT INTO round_robin_cursors (
    context_type, context_id, last_assigned_user_id, last_assigned_at, updated_at
  ) VALUES (
    p_context_type, p_context_id, v_next_user_id, now(), now()
  )
  ON CONFLICT (context_type, context_id) DO UPDATE SET
    last_assigned_user_id = v_next_user_id,
    last_assigned_at = now(),
    updated_at = now();

  RETURN v_next_user_id;
END;
$$ LANGUAGE plpgsql;

ALTER TABLE user_invites DROP COLUMN IF EXISTS in_recruiter_pool;
ALTER TABLE profiles DROP COLUMN IF EXISTS in_recruiter_pool;
