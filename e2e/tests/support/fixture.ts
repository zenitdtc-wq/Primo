import { test as base, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { Owner, Customer } from './driver';
import { demoDrivers } from './demoDriver';
import { appDrivers } from './appDriver';

export const TARGET = (process.env.TARGET || 'demo') as 'demo' | 'app';

type Wire = { id: string; by: string; action: string; effects: string[]; notify: string; max_delay_s: number; spec: string; phase: string };
// seed/wiring.json of the build pack (one level up from e2e/), or a local copy
const wiringPath = [path.resolve(__dirname, '../../../seed/wiring.json'), path.resolve(__dirname, '../../seed/wiring.json')].find((p) => fs.existsSync(p))!;
const wiring: { wires: Wire[] } = JSON.parse(fs.readFileSync(wiringPath, 'utf8'));

/** Looks a wire up in seed/wiring.json: the test title and the time the effect may take */
export function wire(id: string) {
  const w = wiring.wires.find((x) => x.id === id);
  if (!w) throw new Error(`Wire ${id} is not in seed/wiring.json`);
  return { title: `${w.id} · ${w.action}`, ms: w.max_delay_s * 1000, w };
}

/**
 * Waits until check() is true: at most the wire's max delay (WIRING.md "Max"), plus a fixed
 * allowance for the test itself to open the screen and read it (slow under parallel runs).
 */
const READ_ALLOWANCE_MS = Number(process.env.READ_ALLOWANCE_MS || 8000);
export async function within(ms: number, check: () => Promise<boolean>, what: string) {
  await expect.poll(check, { message: `Expected within ${ms / 1000}s (+${READ_ALLOWANCE_MS / 1000}s to read the screen): ${what}`, timeout: ms + READ_ALLOWANCE_MS, intervals: [100, 250, 500, 1000] }).toBe(true);
}

export const test = base.extend<{ owner: Owner; customer: Customer }>({
  // owner and customer share one driver instance per test
  owner: async ({ browser }, use, info) => {
    const d = TARGET === 'app' ? await appDrivers(browser) : await demoDrivers(browser);
    (info as any)._drivers = d;
    await use(d.owner);
    await d.close();
  },
  customer: async ({ owner }, use, info) => {
    await use((info as any)._drivers.customer);
  },
});
export { expect };
