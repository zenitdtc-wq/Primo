// Cloudflare Turnstile verification + verified RPC gateway (PRIMO_SPEC.md §3.8, SECURITY.md §1-3).
// Secret key TURNSTILE_SECRET_KEY lives ONLY in Supabase Edge Function secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { handleTurnstileRequest } from './handler.ts';

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

  return handleTurnstileRequest(req, {
    secret,
    isConfigured: Boolean(supabaseUrl && serviceRoleKey),
    anonKey,
    fetchImpl: fetch,
    createAdminClient: (clientIp: string) =>
      createClient(supabaseUrl!, serviceRoleKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: {
          headers:
            clientIp !== 'unknown'
              ? { 'cf-connecting-ip': clientIp, 'x-real-ip': clientIp }
              : {},
        },
      }),
    createUserClient: (authHeader: string, clientIp: string) =>
      createClient(supabaseUrl!, anonKey || serviceRoleKey!, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: {
          headers: {
            Authorization: authHeader,
            ...(clientIp !== 'unknown'
              ? { 'cf-connecting-ip': clientIp, 'x-real-ip': clientIp }
              : {}),
          },
        },
      }),
  });
});
