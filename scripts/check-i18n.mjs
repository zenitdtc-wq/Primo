import fs from 'node:fs';
import path from 'node:path';

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      flatten(v, key, out);
    } else {
      out[key] = String(v);
    }
  }
  return out;
}

const nl = flatten(JSON.parse(fs.readFileSync(path.resolve('i18n/nl.json'), 'utf8')));
const en = flatten(JSON.parse(fs.readFileSync(path.resolve('i18n/en.json'), 'utf8')));

const nlKeys = new Set(Object.keys(nl));
const enKeys = new Set(Object.keys(en));

const missingInEn = [...nlKeys].filter((k) => !enKeys.has(k));
const missingInNl = [...enKeys].filter((k) => !nlKeys.has(k));

const badPlaceholders = [];
const upperBracketRe = /\[[A-Z_]{2,}\]/;
for (const [locale, map] of [
  ['nl', nl],
  ['en', en],
]) {
  for (const [key, value] of Object.entries(map)) {
    if (upperBracketRe.test(value)) {
      badPlaceholders.push(`${locale}:${key} -> ${value}`);
    }
  }
}

const turnhoutHits = [];
for (const [locale, map] of [
  ['nl', nl],
  ['en', en],
]) {
  for (const [key, value] of Object.entries(map)) {
    if (key.startsWith('landing.') && /turnhout/i.test(value)) {
      turnhoutHits.push(`${locale}:${key}`);
    }
  }
}

const landingPath = path.resolve('src/pages/LandingPage.tsx');
if (fs.existsSync(landingPath)) {
  const src = fs.readFileSync(landingPath, 'utf8');
  if (/turnhout/i.test(src)) {
    turnhoutHits.push('src/pages/LandingPage.tsx');
  }
}

let failed = false;
if (missingInEn.length) {
  console.error('Keys in nl.json missing from en.json:', missingInEn.join(', '));
  failed = true;
}
if (missingInNl.length) {
  console.error('Keys in en.json missing from nl.json:', missingInNl.join(', '));
  failed = true;
}
if (badPlaceholders.length) {
  console.error('Forbidden uppercase bracket placeholders found:', badPlaceholders.join('; '));
  failed = true;
}
if (turnhoutHits.length) {
  console.error('Forbidden Turnhout string found in landing copy:', turnhoutHits.join(', '));
  failed = true;
}

if (failed) {
  process.exit(1);
}

console.log(`i18n OK: ${nlKeys.size} keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing Turnhout strings.`);
