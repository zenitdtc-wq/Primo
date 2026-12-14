// Edge Function: notify-new-venue
// Triggered by a Supabase Database Webhook on INSERT into public.venues.
// Sends a notification email via Resend to hallo@primoapp.org with the venue's
// Primo-code, owner email, sector, and ready-to-paste `kit.py` command.
//
// Required Supabase secrets (NEVER hardcode in code or commit):
//   RESEND_API_KEY                   - Resend API key
// Optional Supabase secrets:
//   NOTIFY_NEW_VENUE_WEBHOOK_SECRET  - shared secret matched against `x-webhook-secret` header
//   NOTIFY_NEW_VENUE_TO              - recipient (default: hallo@primoapp.org)
//   NOTIFY_NEW_VENUE_FROM            - verified Resend sender (default: Primo <meldingen@primoapp.org>)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

interface VenueWebhookRecord {
  id?: string;
  name?: string;
  slug?: string;
  primo_code?: string;
  accent_color?: string;
  category_id?: string | null;
  business_type?: string;
  city?: string | null;
  email?: string | null;
  pilot_status?: string;
  is_demo?: boolean;
  created_at?: string;
}

interface DatabaseWebhookPayload {
  type?: string;
  table?: string;
  schema?: string;
  record?: VenueWebhookRecord;
}

function escapeQuoted(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function formatKitCommand(name: string, code: string, color: string, sector: string): string {
  return `python3 kit.py venue "${escapeQuoted(name)}" ${code.trim().toUpperCase()} "${escapeQuoted(color)}" "${escapeQuoted(sector)}"`;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const webhookSecret = Deno.env.get('NOTIFY_NEW_VENUE_WEBHOOK_SECRET');
  if (webhookSecret && req.headers.get('x-webhook-secret') !== webhookSecret) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  if (!resendApiKey) {
    return new Response(JSON.stringify({ error: 'RESEND_API_KEY secret is not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: DatabaseWebhookPayload;
  try {
    body = (await req.json()) as DatabaseWebhookPayload;
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (body.type !== 'INSERT' || body.table !== 'venues' || !body.record?.id) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rec = body.record;
  if (rec.is_demo) {
    return new Response(JSON.stringify({ ok: true, skipped: 'demo_venue' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const venueName = (rec.name ?? '').trim() || '(onbekende zaak)';
  const primoCode = (rec.primo_code ?? '').trim().toUpperCase();
  const accentColor = (rec.accent_color ?? '#E07A5F').trim();
  const pilotStatus = (rec.pilot_status ?? 'pilot').trim();
  let sectorName = (rec.business_type ?? 'zaak').trim();
  let ownerEmail = (rec.email ?? '').trim();

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (supabaseUrl && serviceRoleKey) {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    if (rec.category_id) {
      const { data: cat } = await admin
        .from('categories')
        .select('name_nl, slug')
        .eq('id', rec.category_id)
        .maybeSingle();
      if (cat?.name_nl) {
        sectorName = String(cat.name_nl);
      }
    }

    if (!ownerEmail) {
      const { data: staffRow } = await admin
        .from('venue_staff')
        .select('user_id')
        .eq('venue_id', rec.id)
        .eq('role', 'owner')
        .eq('active', true)
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (staffRow?.user_id) {
        const { data: userRes } = await admin.auth.admin.getUserById(String(staffRow.user_id));
        if (userRes?.user?.email) {
          ownerEmail = userRes.user.email;
        }
      }
    }
  }

  const kitCmd = formatKitCommand(venueName, primoCode, accentColor, sectorName);
  const toAddress = Deno.env.get('NOTIFY_NEW_VENUE_TO') || 'hallo@primoapp.org';
  const fromAddress = Deno.env.get('NOTIFY_NEW_VENUE_FROM') || 'Primo <meldingen@primoapp.org>';

  const textBody = [
    `Nieuwe zaak aangemeld op Primo:`,
    ``,
    `Naam:         ${venueName}`,
    `Sector:       ${sectorName}`,
    `Stad:         ${rec.city || '—'}`,
    `Primo-code:   ${primoCode}`,
    `Eigenaar:     ${ownerEmail || '—'}`,
    `Status pilot: ${pilotStatus}`,
    `Aangemaakt:   ${rec.created_at || new Date().toISOString()}`,
    `Link:         https://primoapp.org/q/${primoCode}`,
    ``,
    `Kit-commando:`,
    kitCmd,
  ].join('\n');

  const resendRes = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromAddress,
      to: [toAddress],
      subject: `Nieuwe zaak op Primo: ${venueName} (${primoCode})`,
      text: textBody,
    }),
  });

  if (!resendRes.ok) {
    const errText = await resendRes.text();
    console.error('[notify-new-venue] Resend failed:', resendRes.status, errText);
    return new Response(JSON.stringify({ error: 'Email delivery failed', status: resendRes.status }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ ok: true, venue_id: rec.id, primo_code: primoCode }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
});
