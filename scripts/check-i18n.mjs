import fs from 'node:fs';
import path from 'node:path';

// Static sales demo bundle is standalone HTML and excluded from i18n checks
const EXCLUDED_DIRS = ['public/demo'];
void EXCLUDED_DIRS;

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
    turnhoutHits.push('src/pages/LandingPage.tsx (use company.address i18n key for legal footer only)');
  }
}

// Verify every non-excluded category in seed/categories.csv has a friendly your_venue label (§11.2.1)
const missingYourVenue = [];
const csvPath = path.resolve('seed/categories.csv');
if (fs.existsSync(csvPath)) {
  const lines = fs.readFileSync(csvPath, 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
  for (const line of lines) {
    const cols = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQ = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        cols.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    const status = (cols[3] ?? '').trim().toLowerCase();
    const slug = (cols[8] ?? '').trim();
    const yourVenue = (cols[14] ?? '').trim();
    if (status !== 'uitgesloten' && (!yourVenue || yourVenue === '—' || upperBracketRe.test(yourVenue))) {
      missingYourVenue.push(slug || line.slice(0, 30));
    }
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
if (missingYourVenue.length) {
  console.error('Categories missing friendly your_venue label (§11.2.1):', missingYourVenue.join(', '));
  failed = true;
}

if (failed) {
  process.exit(1);
}

console.log(
  `i18n OK: ${nlKeys.size} keys in parity (nl-BE & en), 0 forbidden placeholders, 0 landing marketing Turnhout strings, all active categories have friendly your_venue labels.`,
);
