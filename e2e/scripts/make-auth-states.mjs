#!/usr/bin/env node
/**
 * Interactive helper to save Playwright storageState files for staging E2E runs
 * (`e2e/.auth/owner.json` and `e2e/.auth/customer.json`) using normal browser sign-in
 * (no service-role keys in the frontend).
 *
 * Usage:
 *   PRIMO_URL=https://staging.primoapp.org npm run auth:record -- owner
 *   PRIMO_URL=https://staging.primoapp.org npm run auth:record -- customer
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { chromium } from '@playwright/test';

const role = (process.argv[2] || '').toLowerCase();
if (role !== 'owner' && role !== 'customer') {
  console.error('Usage: node scripts/make-auth-states.mjs <owner|customer>');
  process.exit(1);
}

const baseUrl = process.env.PRIMO_URL || 'http://127.0.0.1:5173';
if (/^https?:\/\/(www\.)?primoapp\.org/i.test(baseUrl)) {
  console.error('Refusing to record auth state against production URL. Use staging or local dev.');
  process.exit(1);
}

const outDir = path.resolve('.auth');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `${role}.json`);

const browser = await chromium.launch({ headless: false });
const context = await browser.newContext({ viewport: { width: 400, height: 860 } });
const page = await context.newPage();

await page.goto(`${baseUrl}/login`);
console.log(`\nLog in as the seeded ${role} account in the opened browser window.`);
console.log(`Once signed in, press Enter here to save storage state to ${outFile}...`);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
await new Promise((resolve) => rl.question('', resolve));
rl.close();

await context.storageState({ path: outFile });
await browser.close();
console.log(`Saved ${outFile} (ignored by .gitignore).`);
