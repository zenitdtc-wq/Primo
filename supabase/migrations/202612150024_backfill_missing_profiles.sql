-- Bundel 15 dec 2026 — Part 1: Account delete & orphan profiles fix.
-- 1. Re-assert public.handle_new_user() + trigger on_auth_user_created.
-- 2. Idempotently backfill missing public.profiles rows (is_admin stays false).
-- 3. Update public.anonymize_my_account() so it anonymizes business/child records,
--    blocks platform admins from self-deletion, and NEVER deletes public.profiles
--    (public.profiles is removed via ON DELETE CASCADE when auth.users is deleted).

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, locale, is_admin)
  VALUES (
    NEW.id,
    coalesce(NEW.raw_user_meta_data ->> 'display_name', ''),
    CASE
      WHEN NEW.raw_user_meta_data ->> 'locale' IN ('nl-BE', 'en') THEN NEW.raw_user_meta_data ->> 'locale'
      ELSE 'nl-BE'
    END,
    false
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.backfill_missing_profiles()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_inserted integer := 0;
BEGIN
  INSERT INTO public.profiles (id, display_name, locale, is_admin)
  SELECT
    u.id,
    coalesce(u.raw_user_meta_data ->> 'display_name', ''),
    CASE
      WHEN u.raw_user_meta_data ->> 'locale' IN ('nl-BE', 'en') THEN u.raw_user_meta_data ->> 'locale'
      ELSE 'nl-BE'
    END,
    false
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE p.id IS NULL
  ON CONFLICT (id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.backfill_missing_profiles() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.backfill_missing_profiles() TO service_role;

-- Backfill any existing auth.users rows missing a public.profiles row (idempotent; is_admin = false).
SELECT public.backfill_missing_profiles();

CREATE OR REPLACE FUNCTION public.anonymize_my_account()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_uid AND is_admin = true
  ) THEN
    RAISE EXCEPTION 'Platform admin account cannot be self-deleted' USING ERRCODE = '42501';
  END IF;

  UPDATE public.bookings
  SET customer_id = NULL, customer_name = '', address_id = NULL, notes = NULL, extra_fields = '{}'::jsonb
  WHERE customer_id = v_uid;

  UPDATE public.orders
  SET customer_id = NULL, customer_name = '', address_id = NULL, delivery_address_snapshot = NULL, notes = NULL, gift_message = NULL
  WHERE customer_id = v_uid;

  DELETE FROM public.product_holds WHERE customer_id = v_uid;
  DELETE FROM public.booking_waitlist WHERE customer_id = v_uid;
  DELETE FROM public.customer_series WHERE customer_id = v_uid;
  DELETE FROM public.customer_addresses WHERE customer_id = v_uid;
  DELETE FROM public.follows WHERE customer_id = v_uid;
  DELETE FROM public.loyalty_cards WHERE customer_id = v_uid;
  DELETE FROM public.push_subscriptions WHERE user_id = v_uid;

  PERFORM public.write_audit_log(NULL, 'delete_own_account', 'profiles', v_uid::text, '{}'::jsonb);

  -- Intentionally do NOT delete public.profiles here.
  -- public.profiles.id references auth.users(id) ON DELETE CASCADE, so the profile
  -- disappears atomically when the account-delete Edge Function deletes the auth user.
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.anonymize_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anonymize_my_account() TO authenticated;
