-- Phase 05d — Cleanup duplicate test venues created by repeating signup.
-- DO NOT run automatically. Matei runs Part 1 (read-only SELECT) first in the
-- Supabase SQL Editor, verifies the list, and then runs Part 2 if satisfied.
-- Safety guarantees:
--   - Keeps the oldest venue per (owner, normalized name) untouched.
--   - Only sets duplicates to pilot_status = 'paused'.
--   - NEVER deletes any venue row and NEVER modifies any Primo-code.

-- =============================================================================
-- PART 1 (READ-ONLY): Inspect duplicate venues per owner with the same name
-- =============================================================================
WITH owner_venues AS (
  SELECT
    vs.user_id AS owner_id,
    u.email AS owner_email,
    v.id AS venue_id,
    v.name AS venue_name,
    v.slug,
    btrim(v.primo_code) AS primo_code,
    v.status,
    v.pilot_status,
    v.created_at,
    ROW_NUMBER() OVER (
      PARTITION BY vs.user_id, lower(btrim(v.name))
      ORDER BY v.created_at ASC, v.id ASC
    ) AS duplicate_rank,
    COUNT(*) OVER (
      PARTITION BY vs.user_id, lower(btrim(v.name))
    ) AS same_name_count
  FROM public.venue_staff vs
  JOIN public.venues v ON v.id = vs.venue_id
  LEFT JOIN auth.users u ON u.id = vs.user_id
  WHERE vs.role = 'owner'
    AND vs.active = true
    AND v.is_demo = false
)
SELECT
  owner_email,
  venue_name,
  slug,
  primo_code,
  status,
  pilot_status,
  created_at,
  duplicate_rank,
  CASE
    WHEN duplicate_rank = 1 THEN 'KEEP (oldest)'
    ELSE 'DUPLICATE -> pause'
  END AS planned_action
FROM owner_venues
WHERE same_name_count > 1
ORDER BY owner_email, lower(btrim(venue_name)), duplicate_rank;

-- =============================================================================
-- PART 2 (WRITE — run ONLY after checking Part 1 output above)
-- Sets duplicate venues (duplicate_rank > 1) to pilot_status = 'paused'.
-- Uncomment BEGIN ... COMMIT below when ready to execute.
-- =============================================================================
/*
BEGIN;

WITH duplicate_ids AS (
  SELECT venue_id
  FROM (
    SELECT
      v.id AS venue_id,
      ROW_NUMBER() OVER (
        PARTITION BY vs.user_id, lower(btrim(v.name))
        ORDER BY v.created_at ASC, v.id ASC
      ) AS duplicate_rank
    FROM public.venue_staff vs
    JOIN public.venues v ON v.id = vs.venue_id
    WHERE vs.role = 'owner'
      AND vs.active = true
      AND v.is_demo = false
  ) ranked
  WHERE duplicate_rank > 1
)
UPDATE public.venues v
SET pilot_status = 'paused'
FROM duplicate_ids d
WHERE v.id = d.venue_id
  AND v.pilot_status <> 'paused'
RETURNING v.id, v.name, v.slug, btrim(v.primo_code) AS primo_code, v.pilot_status;

COMMIT;
*/
