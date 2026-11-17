-- Migration 273: an explicit recruiter pool.
--
-- Nathan added Jake Millard as an admin on 12 Nov 2026 without assigning him
-- to any pipeline, and he was given a website lead four days later. Every
-- live form automation leaves "round_robin_users" empty, which meant "every
-- active recruiter, admin and super admin", so anyone added to the CRM in a
-- staff role started taking leads immediately.
--
-- Being in the rotation is now a choice made per person when they are added
-- (and editable later), not a side effect of their role. Only people with
-- in_recruiter_pool = true are given deals automatically: form submissions,
-- website deposits, Smart Deal round-robin and the Outlook "create deal"
-- prompt. Picking an owner by hand is unchanged.
--
-- Undo: supabase/rollbacks/273_down.sql

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS in_recruiter_pool BOOLEAN NOT NULL DEFAULT false;

-- Carried on the invite so the choice made in "Invite User" is applied when
-- the person accepts, the same way pipeline_ids is.
ALTER TABLE user_invites
  ADD COLUMN IF NOT EXISTS in_recruiter_pool BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN profiles.in_recruiter_pool IS
  'Receives deals automatically (form submissions, deposits, round-robin). Set by an admin when the user is added.';

-- Keep today's rotation exactly as it is, minus Jake: the people already
-- taking leads are the active staff assigned to at least one pipeline.
-- Jake has no pipelines, so he is left out, which is what Nathan asked for.
UPDATE profiles
SET in_recruiter_pool = true
WHERE role IN ('recruiter', 'admin', 'super_admin')
  AND is_active = true
  AND lower(email) <> 'superadmin@theinternationalfootballgroup.com'
  AND cardinality(coalesce(pipeline_assignments, '{}')) > 0;

-- Recruiters may edit their own profile row (migration 137), so without this
-- anyone could put themselves in or out of the rotation. Admins and the
-- service role (auth.uid() IS NULL) may change it.
CREATE OR REPLACE FUNCTION public.prevent_recruiter_pool_self_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.in_recruiter_pool IS DISTINCT FROM OLD.in_recruiter_pool
     AND auth.uid() IS NOT NULL
     AND public.current_user_role() NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Only admins can change who is in the recruiter pool';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_recruiter_pool_self_change ON profiles;
CREATE TRIGGER trg_prevent_recruiter_pool_self_change
  BEFORE UPDATE ON profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_recruiter_pool_self_change();

-- The shared rotation only hands deals to pool members. This is the final
-- safeguard: it covers the form-webhook edge function (used by "Reprocess"
-- and "Test webhook") without redeploying it, and automations whose saved
-- round_robin_users still name someone who has since left the pool.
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
  WHERE lower(p.email) <> 'superadmin@theinternationalfootballgroup.com'
    AND p.in_recruiter_pool = true;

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
