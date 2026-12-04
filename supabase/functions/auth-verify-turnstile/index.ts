// Phase 01 Cloudflare Turnstile verification + rate limit Edge Function (PRIMO_SPEC.md §3.8, SECURITY.md §1-3).
// Secret key TURNSTILE_SECRET_KEY lives ONLY in Supabase Edge Function secrets.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!secret || !supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Server verification not configured' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const body = (await req.json().catch(() => ({}))) as { token?: string; action?: string };
  if (!body.token) {
    return new Response(JSON.stringify({ ok: false, error: 'Missing Turnstile token' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? 'unknown';
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: allowed, error: rateErr } = await admin.rpc('hit', {
    p_key: `turnstile:${body.action ?? 'auth'}:${ip}`,
    p_max: 15,
    p_window_seconds: 300,
  });

  if (rateErr || !allowed) {
    return new Response(JSON.stringify({ ok: false, error: 'Too many requests' }), {
      status: 429,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', body.token);
  if (ip !== 'unknown') form.append('remoteip', ip);

  const verifyResp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form,
  });
  const outcome = (await verifyResp.json()) as { success?: boolean; 'error-codes'?: string[] };

  return new Response(
    JSON.stringify({ ok: Boolean(outcome.success), codes: outcome['error-codes'] ?? [] }),
    {
      status: outcome.success ? 200 : 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    },
  );
});
