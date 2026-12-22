import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';

/**
 * Helpers for specs that run against the LOCAL Supabase stack only (never production):
 * `docker exec supabase_db_primo psql` for fixtures and the local Mailpit for the 6-digit login code.
 */
export const MAILPIT = process.env.MAILPIT_URL || 'http://localhost:54324';

export function psql(sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', 'supabase_db_primo', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-tA'],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

export async function latestAuthCode(email: string, notBefore = 0): Promise<string> {
  for (let i = 0; i < 40; i += 1) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const data = (await res.json()) as { messages?: Array<{ Subject: string; Created: string }> };
    const msg = data.messages?.find((m) => Date.parse(m.Created) >= notBefore - 2000);
    const m = /(\d{6})/.exec(msg?.Subject ?? '');
    if (m) return m[1]!;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no login code mail for ${email}`);
}

/** Logs in with e-mail + 6-digit code (creates the account on first use) and returns the auth user id. */
export async function loginWithCode(page: Page, email: string, next = '/me'): Promise<string> {
  const startedAt = Date.now();
  await page.goto(`/login?next=${encodeURIComponent(next)}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('auth-email-input')).toBeVisible({ timeout: 15_000 });
  const ts = page.getByTestId('turnstile-widget');
  if (await ts.count()) {
    await expect(ts.first()).toHaveAttribute('data-turnstile-state', 'ready', { timeout: 20_000 });
  }
  await page.getByTestId('auth-email-input').fill(email);
  await page.getByTestId('auth-send-code-btn').click();
  const codeInput = page.getByTestId('auth-code-input');
  await expect(codeInput).toBeVisible();
  await codeInput.fill(await latestAuthCode(email, startedAt));
  await page.getByTestId('auth-verify-code-btn').click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  const id = psql(`SELECT id FROM auth.users WHERE lower(email) = lower('${email.replace(/'/g, "''")}');`);
  expect(id).toMatch(/^[0-9a-f-]{36}$/);
  return id;
}
