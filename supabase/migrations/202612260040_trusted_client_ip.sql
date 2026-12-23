-- Trusted client IP header for Edge Function -> PostgREST calls behind Cloudflare.
-- Cloudflare rejects outbound requests carrying cf-connecting-ip (403, error 1000).
-- Edge Function auth-verify-turnstile now forwards x-primo-client-ip on service_role calls only;
-- guest_request_ip_hash() trusts x-primo-client-ip ONLY when auth.role() = 'service_role'.
-- Redefined function: guest_request_ip_hash() (previous: 0031, l. 250).
-- Migrations are NEVER pushed by CI or agent; Matei runs: npx supabase db push --remote

GRANT EXECUTE ON FUNCTION public.hit(text, integer, integer) TO service_role;

-- IP-adres alleen als hash (sleutel voor limieten), nooit leesbaar bewaard.
CREATE OR REPLACE FUNCTION public.guest_request_ip_hash()
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public, extensions, pg_temp
AS $$
DECLARE
  v_headers jsonb;
  v_ip text;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;

  v_ip := coalesce(
    CASE
      WHEN auth.role() = 'service_role' THEN nullif(btrim(v_headers ->> 'x-primo-client-ip'), '')
      ELSE NULL
    END,
    nullif(btrim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1)), ''),
    nullif(btrim(v_headers ->> 'x-real-ip'), ''),
    'unknown'
  );

  RETURN public.guest_sha256('primo-ip-v1:' || v_ip);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guest_request_ip_hash() FROM PUBLIC, anon, authenticated;
