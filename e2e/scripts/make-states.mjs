#!/usr/bin/env node
/**
 * Automated staging helper that creates Playwright storageState files:
 *   e2e/.auth/owner.json
 *   e2e/.auth/customer.json
 *
 * Reads TEST_OWNER_EMAIL, TEST_OWNER_PASSWORD, TEST_CUSTOMER_EMAIL,
 * TEST_CUSTOMER_PASSWORD, PRIMO_URL, PRIMO_VENUE (plus VITE_SUPABASE_URL and
 * VITE_SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_ANON_KEY) from `.env.test`
 * (falling back to `.env.local` for public Supabase URL/key).
 *
 * Security:
 * - Refuses to run against production (`primoapp.org` / `www.primoapp.org`).
 * - NEVER passes or uses the service-role key inside the browser.
 * - Optional server-side (Node-only) membership ensure for the demo venue
 *   runs only if `SUPABASE_SERVICE_ROLE_KEY` is set in `.env.test` / env.
 *
 * Usage (from e2e/ or repo root):
 *   cd e2e && npm run auth:states
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const e2eRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(e2eRoot, '..');

function loadEnvFile(filePath, into) {
  if (!fs.existsSync(filePath)) return;
  const raw = fs.readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in into)) {
      into[key] = val;
    }
  }
}

function loadConfig() {
  const fileVars = {};
  // Priority: process.env > .env.test > .env.local > .env
  loadEnvFile(path.join(repoRoot, '.env.test'), fileVars);
  loadEnvFile(path.join(e2eRoot, '.env.test'), fileVars);
  loadEnvFile(path.join(repoRoot, '.env.local'), fileVars);
  loadEnvFile(path.join(repoRoot, '.env'), fileVars);

  const get = (...keys) => {
    for (const k of keys) {
      if (process.env[k] && process.env[k].trim()) return process.env[k].trim();
      if (fileVars[k] && fileVars[k].trim()) return fileVars[k].trim();
    }
    return '';
  };

  return {
    primoUrl: get('PRIMO_URL') || 'http://127.0.0.1:5173',
    primoVenue: get('PRIMO_VENUE') || 'cafe-de-linde',
    supabaseUrl: get('SUPABASE_URL', 'VITE_SUPABASE_URL').replace(/\/+$/, ''),
    supabaseAnonKey: get(
      'SUPABASE_PUBLISHABLE_KEY',
      'VITE_SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_ANON_KEY',
      'VITE_SUPABASE_ANON_KEY',
    ),
    serviceRoleKey: get('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'),
    ownerEmail: get('TEST_OWNER_EMAIL'),
    ownerPassword: get('TEST_OWNER_PASSWORD'),
    customerEmail: get('TEST_CUSTOMER_EMAIL'),
    customerPassword: get('TEST_CUSTOMER_PASSWORD'),
  };
}

function assertNotProduction(urlStr) {
  let host = '';
  try {
    host = new URL(urlStr).hostname.toLowerCase();
  } catch {
    throw new Error(`Invalid PRIMO_URL: ${urlStr}`);
  }
  if (host === 'primoapp.org' || host === 'www.primoapp.org') {
    throw new Error(
      `Refusing to run make-states against production (${urlStr}). Use staging or local dev.`,
    );
  }
}

function storageKeyForSupabaseUrl(supabaseUrl) {
  const host = new URL(supabaseUrl).hostname;
  const projectRef = host.split('.')[0];
  return `sb-${projectRef}-auth-token`;
}

async function signInWithPassword(supabaseUrl, anonKey, email, password, label) {
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token || !body.refresh_token) {
    const msg = body.error_description || body.msg || body.error || `HTTP ${res.status}`;
    throw new Error(`Supabase password sign-in failed for ${label} (${email}): ${msg}`);
  }

  const expiresAt =
    typeof body.expires_at === 'number'
      ? body.expires_at
      : Math.floor(Date.now() / 1000) + Number(body.expires_in || 3600);

  return {
    access_token: body.access_token,
    token_type: body.token_type || 'bearer',
    expires_in: Number(body.expires_in || 3600),
    expires_at: expiresAt,
    refresh_token: body.refresh_token,
    user: body.user,
  };
}

function buildServiceRoleHeaders(serviceKey) {
  const headers = {
    apikey: serviceKey,
    'Content-Type': 'application/json',
  };
  // Legacy JWT service_role keys require Authorization: Bearer; newer sb_secret_* keys use apikey only.
  if (serviceKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }
  return headers;
}

/**
 * Node-only (NEVER called in browser): ensures the staging test owner is an active
 * `owner` member of demo venue `primoVenue` when SUPABASE_SERVICE_ROLE_KEY / SUPABASE_SECRET_KEY is set.
 */
async function ensureOwnerVenueMembership(cfg, ownerUserId) {
  if (!cfg.serviceRoleKey) {
    return { checked: false, reason: 'no_service_role_key' };
  }

  const headers = buildServiceRoleHeaders(cfg.serviceRoleKey);

  const venueRes = await fetch(
    `${cfg.supabaseUrl}/rest/v1/venues?slug=eq.${encodeURIComponent(cfg.primoVenue)}&select=id,slug,name,is_demo&limit=1`,
    { headers },
  );
  if (!venueRes.ok) {
    throw new Error(`Failed to look up venue ${cfg.primoVenue}: HTTP ${venueRes.status}`);
  }
  const venues = await venueRes.json();
  const venue = Array.isArray(venues) ? venues[0] : null;
  if (!venue) {
    throw new Error(`Venue "${cfg.primoVenue}" not found in staging database.`);
  }
  if (!venue.is_demo && process.env.ALLOW_NON_DEMO_STAGING_VENUE !== 'true') {
    console.warn(
      `[warn] Venue "${cfg.primoVenue}" has is_demo=false; skipping automatic venue_staff upsert (set ALLOW_NON_DEMO_STAGING_VENUE=true on staging if intended).`,
    );
    return { checked: false, reason: 'non_demo_venue', venueId: venue.id };
  }

  const upsertRes = await fetch(
    `${cfg.supabaseUrl}/rest/v1/venue_staff?on_conflict=venue_id,user_id`,
    {
      method: 'POST',
      headers: {
        ...headers,
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        venue_id: venue.id,
        user_id: ownerUserId,
        role: 'owner',
        display_name: 'Test Owner',
        active: true,
      }),
    },
  );
  if (!upsertRes.ok) {
    const errText = await upsertRes.text();
    throw new Error(`Failed to upsert owner into venue_staff: HTTP ${upsertRes.status} ${errText}`);
  }

  return { checked: true, venueId: venue.id, venueName: venue.name };
}

async function saveBrowserState({
  browser,
  primoUrl,
  storageKey,
  session,
  verifyPath,
  readySelector,
  label,
  outFile,
}) {
  const context = await browser.newContext({
    baseURL: primoUrl,
    viewport: { width: 400, height: 860 },
  });

  // Inject ONLY the standard user session (never a service-role key) into origin localStorage
  await context.addInitScript(
    ({ key, val }) => {
      window.localStorage.setItem(key, val);
    },
    { key: storageKey, val: JSON.stringify(session) },
  );

  const page = await context.newPage();
  await page.goto(verifyPath, { waitUntil: 'domcontentloaded' });

  // Wait for app hydration (either expected UI selector or login redirect)
  if (readySelector) {
    await Promise.race([
      page.locator(readySelector).first().waitFor({ state: 'visible', timeout: 15_000 }),
      page.waitForURL(/\/login(\?|$)/, { timeout: 15_000 }),
    ]).catch(() => {});
  } else {
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  }
  await page.waitForTimeout(400);

  const finalUrl = page.url();
  const finalPathname = new URL(finalUrl).pathname;
  if (finalPathname === '/login' || finalPathname.startsWith('/login/')) {
    await context.close();
    throw new Error(
      `${label} session was redirected to ${finalUrl} when opening ${verifyPath}. ` +
        `Check that VITE_SUPABASE_URL in .env.test matches the Supabase project configured on ${primoUrl}.`,
    );
  }

  const bodyText = await page.locator('body').innerText().catch(() => '');

  await context.storageState({ path: outFile });
  await context.close();

  return { finalUrl, bodyText };
}

async function main() {
  const cfg = loadConfig();
  assertNotProduction(cfg.primoUrl);

  const missing = [];
  if (!cfg.supabaseUrl) missing.push('VITE_SUPABASE_URL (or SUPABASE_URL)');
  if (!cfg.supabaseAnonKey) missing.push('VITE_SUPABASE_PUBLISHABLE_KEY (or VITE_SUPABASE_ANON_KEY)');
  if (!cfg.ownerEmail) missing.push('TEST_OWNER_EMAIL');
  if (!cfg.ownerPassword) missing.push('TEST_OWNER_PASSWORD');
  if (!cfg.customerEmail) missing.push('TEST_CUSTOMER_EMAIL');
  if (!cfg.customerPassword) missing.push('TEST_CUSTOMER_PASSWORD');

  if (missing.length > 0) {
    console.error('Missing required variables in .env.test / environment:\n  - ' + missing.join('\n  - '));
    process.exit(1);
  }

  console.log(`Target URL:   ${cfg.primoUrl}`);
  console.log(`Demo venue:   ${cfg.primoVenue}`);
  console.log(`Supabase URL: ${cfg.supabaseUrl}`);

  const ownerSession = await signInWithPassword(
    cfg.supabaseUrl,
    cfg.supabaseAnonKey,
    cfg.ownerEmail,
    cfg.ownerPassword,
    'owner',
  );
  console.log(`Signed in owner (${ownerSession.user?.id}).`);

  const customerSession = await signInWithPassword(
    cfg.supabaseUrl,
    cfg.supabaseAnonKey,
    cfg.customerEmail,
    cfg.customerPassword,
    'customer',
  );
  console.log(`Signed in customer (${customerSession.user?.id}).`);

  const membership = await ensureOwnerVenueMembership(cfg, ownerSession.user?.id);
  if (membership.checked) {
    console.log(`Ensured owner membership on demo venue "${cfg.primoVenue}" (${membership.venueId}).`);
  } else if (membership.reason === 'no_service_role_key') {
    console.log(
      'Note: SUPABASE_SERVICE_ROLE_KEY not set — assuming test owner is already in venue_staff for ' +
        cfg.primoVenue +
        '.',
    );
  }

  const outDir = path.join(e2eRoot, '.auth');
  fs.mkdirSync(outDir, { recursive: true });
  const ownerOut = path.join(outDir, 'owner.json');
  const customerOut = path.join(outDir, 'customer.json');
  const storageKey = storageKeyForSupabaseUrl(cfg.supabaseUrl);

  const browser = await chromium.launch({ headless: true });
  try {
    const ownerCheck = await saveBrowserState({
      browser,
      primoUrl: cfg.primoUrl,
      storageKey,
      session: ownerSession,
      verifyPath: `/studio/${cfg.primoVenue}`,
      readySelector: '[data-testid="primo-button"]',
      label: 'owner',
      outFile: ownerOut,
    });
    console.log(`Saved ${path.relative(repoRoot, ownerOut)} (verified at ${ownerCheck.finalUrl}).`);

    if (/geen toegang|access denied|geen actief personeelslid|not an active staff/i.test(ownerCheck.bodyText)) {
      console.warn(
        `\n[warn] Owner loaded /studio/${cfg.primoVenue} without staff access (or the venue query failed — check that all migrations including Phase 05 0016/0017 are applied on staging).\n` +
          `If staff membership is missing, add SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) to .env.test (staging only, gitignored) OR run in Supabase SQL Editor:\n` +
          `  INSERT INTO public.venue_staff (venue_id, user_id, role, display_name, active)\n` +
          `  SELECT id, '${ownerSession.user?.id}', 'owner', 'Test Owner', true\n` +
          `  FROM public.venues WHERE slug = '${cfg.primoVenue}'\n` +
          `  ON CONFLICT (venue_id, user_id) DO UPDATE SET role = 'owner', active = true;\n`,
      );
    }

    const customerCheck = await saveBrowserState({
      browser,
      primoUrl: cfg.primoUrl,
      storageKey,
      session: customerSession,
      verifyPath: `/v/${cfg.primoVenue}`,
      readySelector: '[data-testid="header"], [data-testid="hub-root"]',
      label: 'customer',
      outFile: customerOut,
    });
    console.log(
      `Saved ${path.relative(repoRoot, customerOut)} (verified at ${customerCheck.finalUrl}).`,
    );
    if (/bestaat niet|not found/i.test(customerCheck.bodyText)) {
      console.warn(
        `\n[warn] Customer loaded /v/${cfg.primoVenue} and saw a not-found page. ` +
          `Check that demo venue "${cfg.primoVenue}" is published AND all migrations (including Phase 05 0016/0017) are applied on staging.\n`,
      );
    }
  } finally {
    await browser.close();
  }

  console.log('\nDone! Both storage states saved under e2e/.auth/ (gitignored).');
  console.log('\nRun the live W20 test against staging:');
  console.log('\n  PowerShell (from repo root):');
  console.log('    cd e2e');
  console.log(`    $env:PRIMO_URL = "${cfg.primoUrl}"`);
  console.log(`    $env:PRIMO_VENUE = "${cfg.primoVenue}"`);
  console.log('    $env:OWNER_STATE = ".auth/owner.json"');
  console.log('    $env:CUSTOMER_STATE = ".auth/customer.json"');
  console.log('    npm run test:wires:app -- tests/wires/owner-to-customer.spec.ts -g "W20"');
  console.log('\n  Bash / macOS / Linux (from e2e/):');
  console.log(
    `    PRIMO_URL="${cfg.primoUrl}" PRIMO_VENUE="${cfg.primoVenue}" OWNER_STATE=".auth/owner.json" CUSTOMER_STATE=".auth/customer.json" npm run test:wires:app -- tests/wires/owner-to-customer.spec.ts -g "W20"`,
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
