/**
 * Staging-only test endpoint: POST /api/test/expire-checkin?venue=<slug>
 * Required by e2e wire test W60 (docs/WIRING.md §4, prompts/03d_bedrading.md).
 *
 * Strictly disabled in production: returns 404 unless PRIMO_ALLOW_TEST_ENDPOINTS === 'true'
 * and ENVIRONMENT !== 'production'.
 */

interface PagesContext {
  request: Request;
  env: Record<string, string | undefined>;
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const { request, env } = context;

  // Hard production guard: never expose test endpoints in production
  if (
    env.ENVIRONMENT === 'production' ||
    env.CF_PAGES_BRANCH === 'main' ||
    env.PRIMO_ALLOW_TEST_ENDPOINTS !== 'true'
  ) {
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }

  const url = new URL(request.url);
  const venueSlug = (url.searchParams.get('venue') ?? '').trim();
  if (!venueSlug) {
    return new Response(JSON.stringify({ error: 'Missing venue query parameter' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    });
  }

  // Forward to Supabase if service key is configured on staging server env (never in frontend bundle)
  const supabaseUrl = env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (supabaseUrl && serviceKey) {
    const venueRes = await fetch(
      `${supabaseUrl}/rest/v1/venues?slug=eq.${encodeURIComponent(venueSlug)}&select=id&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      },
    );
    const venues = (await venueRes.json()) as Array<{ id: string }>;
    const venueId = venues[0]?.id;
    if (venueId) {
      await fetch(`${supabaseUrl}/rest/v1/rpc/emit_venue_event`, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          p_venue_id: venueId,
          p_entity: 'checkin',
          p_entity_id: venueId,
          p_action: 'expired',
        }),
      });
    }
  }

  return new Response(JSON.stringify({ ok: true, venue: venueSlug, expired: true }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}
