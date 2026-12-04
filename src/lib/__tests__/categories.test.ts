import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BUSINESS_TYPES,
  generateSeedMigrationSql,
  loadCategoriesFromCsv,
  parseTypeText,
} from '../../../scripts/seed-categories.mjs';
import {
  filterCategories,
  getLocalSeedCategories,
  groupCategoriesByLocale,
  resolveYourVenueLabel,
} from '@/lib/categories';

describe('Phase 02 — Category registry CSV seed & helpers', () => {
  it('imports all 138 rows from seed/categories.csv with 6 business types and 0 duplicate slugs', () => {
    const categories = loadCategoriesFromCsv();
    expect(BUSINESS_TYPES).toHaveLength(6);
    expect(categories).toHaveLength(138);

    const slugs = new Set(categories.map((c: { slug: string }) => c.slug));
    expect(slugs.size).toBe(138);

    const excluded = categories.filter((c: { status: string }) => c.status === 'excluded');
    expect(excluded.map((c: { slug: string }) => c.slug).sort()).toEqual([
      'erotische-diensten-escort',
      'grote-ketens-en-ondernemingen',
      'speelautomatenhal',
    ]);
    for (const row of excluded) {
      expect(row.business_type).toBeNull();
      expect(row.starter_allowed).toBe(false);
    }
  });

  it('maps CSV Type text to business_type and extra_capabilities per PRIMO_SPEC §4', () => {
    expect(parseTypeText('Horeca', 'Reservaties')).toEqual({
      business_type: 'horeca',
      extra_capabilities: [],
    });
    expect(parseTypeText('Winkel + Afspraak', 'Vooraf aanvragen per maat')).toEqual({
      business_type: 'shop',
      extra_capabilities: ['appointment', 'prerequest'],
    });
    expect(parseTypeText('Aanvraag + offerte + terugkerend', 'Offerte')).toEqual({
      business_type: 'quote',
      extra_capabilities: ['recurring'],
    });
    expect(parseTypeText('Winkel + verhuur', 'Verhuur met data')).toEqual({
      business_type: 'shop',
      extra_capabilities: ['rental'],
    });
    expect(parseTypeText('Winkel + levering', 'Online bestellen')).toEqual({
      business_type: 'shop',
      extra_capabilities: ['delivery'],
    });
    expect(parseTypeText('Capaciteit + Afspraak + Terugkerend', 'Lessen')).toEqual({
      business_type: 'capacity',
      extra_capabilities: ['appointment', 'recurring'],
    });
    expect(parseTypeText('—', '—')).toEqual({
      business_type: null,
      extra_capabilities: [],
    });
  });

  it('enforces §4 & §9 sector rules (sober tone, regulated, massage wording, preorder_default)', () => {
    const categories = loadCategoriesFromCsv();
    const bySlug = new Map(categories.map((c) => [c.slug, c]));

    const sauna = bySlug.get('sauna')!;
    expect(sauna.business_type).toBe('capacity');
    expect(sauna.status).toBe('coming_soon');

    const massage = bySlug.get('wellnessmassage')!;
    expect(massage.name_nl.toLowerCase()).toContain('wellness');
    expect(massage.name_nl.toLowerCase()).toContain('therapeutische massage');

    const funeral = bySlug.get('begrafenisondernemer')!;
    const mason = bySlug.get('grafsteenhouwer')!;
    expect(funeral.tone).toBe('sober');
    expect(mason.tone).toBe('sober');

    const taxi = bySlug.get('taxi')!;
    const physio = bySlug.get('kinesitherapeut')!;
    expect(taxi.regulated).toBe(true);
    expect(taxi.starter_allowed).toBe(true);
    expect(physio.regulated).toBe(true);
    expect(physio.starter_allowed).toBe(false);

    const bakery = bySlug.get('bakker')!;
    expect(bakery.preorder_default).toBe('on_timed');
    expect(bakery.labels.your_venue).toEqual({ nl: 'Jouw bakkerij', en: 'Your bakery' });
  });

  it('keeps generated seed migration SQL byte-for-byte in sync with seed/categories.csv', () => {
    const migrationPath = path.resolve(
      'supabase/migrations/202612040004_category_registry_seed_and_venues_fk.sql',
    );
    const onDisk = fs.readFileSync(migrationPath, 'utf8');
    const generated = generateSeedMigrationSql(loadCategoriesFromCsv());
    expect(onDisk).toBe(generated);
  });

  it('filters, groups and resolves friendly venue names (§11.2.1)', () => {
    const localCats = getLocalSeedCategories();
    expect(localCats).toHaveLength(138);

    const saunaMatches = filterCategories(localCats, 'sauna');
    expect(saunaMatches.some((c) => c.slug === 'sauna')).toBe(true);

    const grouped = groupCategoriesByLocale(localCats.filter((c) => c.status !== 'excluded'), 'nl-BE');
    expect(grouped.length).toBeGreaterThanOrEqual(14);

    const bakery = localCats.find((c) => c.slug === 'bakker');
    expect(resolveYourVenueLabel(bakery, 'nl-BE', 'Jouw zaak')).toBe('Jouw bakkerij');
    expect(resolveYourVenueLabel(bakery, 'nl-BE', 'Jouw zaak', 'Bakkerij Jos')).toBe('Bakkerij Jos');
    expect(resolveYourVenueLabel(null, 'nl-BE', 'Jouw zaak')).toBe('Jouw zaak');
  });
});
