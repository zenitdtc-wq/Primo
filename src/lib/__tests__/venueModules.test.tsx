import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import {
  computeTodayDealCountdown,
  getDefaultModulesForCategory,
  mergeVenueModules,
  normalizeTipMeta,
  selectActiveWeekDeals,
  type ModulePostRow,
} from '@/lib/venueModules';
import { sanitizeSvgForRaster, validateEmblemFile } from '@/lib/emblemUpload';
import { TodayDealCard } from '@/components/hub/TodayDealCard';
import { WeekDealsStrip } from '@/components/hub/WeekDealsStrip';
import { TipsPostsSection } from '@/components/hub/TipsPostsSection';
import { StudioModulesPanel } from '@/components/studio/StudioModulesPanel';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('P22 venueModules pure logic', () => {
  it('maps core sectors to exact P22 defaults and falls back to all OFF', () => {
    expect(getDefaultModulesForCategory('bakker')).toEqual({
      today_deal: true,
      week_deals: true,
      posts_tips: true,
      posts_tips_label: 'recipe',
    });
    expect(getDefaultModulesForCategory('slager').posts_tips).toBe(true);
    expect(getDefaultModulesForCategory('kaaswinkel').posts_tips).toBe(true);
    expect(getDefaultModulesForCategory('delicatessen').posts_tips_label).toBe('recipe');

    expect(getDefaultModulesForCategory('cafe')).toEqual({
      today_deal: true,
      week_deals: true,
      posts_tips: false,
      posts_tips_label: 'recipe',
    });
    expect(getDefaultModulesForCategory('restaurant').today_deal).toBe(true);
    expect(getDefaultModulesForCategory('kledingwinkel')).toEqual({
      today_deal: true,
      week_deals: true,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
    expect(getDefaultModulesForCategory('bandenzaak')).toEqual({
      today_deal: false,
      week_deals: true,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
    expect(getDefaultModulesForCategory('garage-onderhoud').week_deals).toBe(true);
    expect(getDefaultModulesForCategory('kapper')).toEqual({
      today_deal: true,
      week_deals: false,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
    expect(getDefaultModulesForCategory('schoonheidssalon').today_deal).toBe(true);
    expect(getDefaultModulesForCategory('loodgieter-sanitair')).toEqual({
      today_deal: false,
      week_deals: false,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
    expect(getDefaultModulesForCategory('elektricien').today_deal).toBe(false);
    expect(getDefaultModulesForCategory(null)).toEqual({
      today_deal: false,
      week_deals: false,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
    expect(getDefaultModulesForCategory('unknown-sector')).toEqual({
      today_deal: false,
      week_deals: false,
      posts_tips: false,
      posts_tips_label: 'tip',
    });
  });

  it('merges saved modules without overwriting explicit owner flags', () => {
    const merged = mergeVenueModules(
      {
        today_deal: false,
        week_deals: false,
        posts_tips: true,
        posts_tips_label: 'tip',
        modules_initialized_at: '2026-12-24T10:00:00Z',
      },
      'bakker',
    );
    expect(merged.today_deal).toBe(false);
    expect(merged.week_deals).toBe(false);
    expect(merged.posts_tips).toBe(true);
    expect(merged.posts_tips_label).toBe('tip');
  });

  it('formats hh:mm:ss countdown and expires cleanly at <= 0', () => {
    const base = Date.UTC(2026, 11, 24, 12, 0, 0);
    const ends = new Date(base + (2 * 3600 + 5 * 60 + 9) * 1000).toISOString();
    const res = computeTodayDealCountdown(ends, base);
    expect(res.expired).toBe(false);
    expect(res.hms).toBe('02:05:09');
    expect(res.remainingHoursCeil).toBe(3);

    expect(computeTodayDealCountdown(ends, Date.parse(ends)).expired).toBe(true);
  });

  it('selectActiveWeekDeals requires module ON and >= 2 active offers, sorted by earliest end', () => {
    const now = Date.UTC(2026, 11, 24, 12, 0, 0);
    const makeOffer = (id: string, endOffsetHours: number | null): ModulePostRow => ({
      id,
      type: 'offer',
      title: id,
      body: 'actie',
      valid_until: endOffsetHours === null ? null : new Date(now + endOffsetHours * 3600_000).toISOString(),
      created_at: new Date(now - 1000).toISOString(),
    });

    const single = [makeOffer('o1', 12)];
    expect(selectActiveWeekDeals(single, true, now)).toEqual([]);

    const multiple = [
      makeOffer('o-no-end', null),
      makeOffer('o-late', 48),
      makeOffer('o-expired', -2),
      makeOffer('o-soon', 6),
    ];
    expect(selectActiveWeekDeals(multiple, false, now)).toEqual([]);
    const sorted = selectActiveWeekDeals(multiple, true, now);
    expect(sorted.map((o) => o.id)).toEqual(['o-soon', 'o-late', 'o-no-end']);
  });

  it('normalizeTipMeta strips ingredients when label_kind is tip', () => {
    expect(
      normalizeTipMeta({ label_kind: 'tip', ingredients: ['200g bloem'] }).ingredients,
    ).toEqual([]);
    expect(
      normalizeTipMeta({ label_kind: 'recipe', ingredients: [' 200g bloem ', ''] }).ingredients,
    ).toEqual(['200g bloem']);
  });

  it('validates emblem files and sanitizes SVG scripts', () => {
    expect(() => validateEmblemFile({ type: 'image/png', size: 1024, name: 'logo.png' })).not.toThrow();
    expect(() => validateEmblemFile({ type: 'image/svg+xml', size: 512, name: 'logo.svg' })).not.toThrow();
    expect(() => validateEmblemFile({ type: 'application/pdf', size: 512, name: 'doc.pdf' })).toThrow(
      'INVALID_EMBLEM_TYPE',
    );
    const dirty = '<svg onload="alert(1)"><script>alert(2)</script><circle cx="10" cy="10" r="5"/></svg>';
    const clean = sanitizeSvgForRaster(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onload');
    expect(clean).toContain('<circle');
  });
});

describe('P22 Hub & Studio components', () => {
  it('TodayDealCard ticks hh:mm:ss and disappears automatically on expiry without reload', () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-24T12:00:00Z');
    vi.setSystemTime(now);
    const onExpired = vi.fn();

    const post: ModulePostRow = {
      id: 'td-1',
      type: 'today_deal',
      title: '2+1 croissants',
      body: 'Vers uit de oven',
      ends_at: new Date(now.getTime() + 5000).toISOString(),
      created_at: now.toISOString(),
    };

    render(
      <LocaleProvider>
        <TodayDealCard post={post} onExpired={onExpired} />
      </LocaleProvider>,
    );

    expect(screen.getByTestId('hub-today-deal')).toBeInTheDocument();
    expect(screen.getByTestId('hub-today-deal-countdown')).toHaveTextContent('00:00:05');

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId('hub-today-deal-countdown')).toHaveTextContent('00:00:03');

    act(() => {
      vi.advanceTimersByTime(3500);
    });
    expect(screen.queryByTestId('hub-today-deal')).not.toBeInTheDocument();
    expect(onExpired).toHaveBeenCalled();
  });

  it('TodayDealCard renders static "Nog X uur" under prefers-reduced-motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          onchange: null,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          addListener: vi.fn(),
          removeListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as unknown as MediaQueryList,
    );

    const post: ModulePostRow = {
      id: 'td-rm',
      type: 'today_deal',
      title: 'Warme koffiekoeken',
      body: '',
      ends_at: new Date(Date.now() + 2.5 * 3600_000).toISOString(),
      created_at: new Date().toISOString(),
    };

    render(
      <LocaleProvider>
        <TodayDealCard post={post} />
      </LocaleProvider>,
    );

    const timer = screen.getByTestId('hub-today-deal-countdown');
    expect(timer).toHaveAttribute('data-reduced-motion', 'true');
    expect(timer.textContent).toMatch(/Nog 3 uur/);
  });

  it('WeekDealsStrip and TipsPostsSection render nothing when empty / < 2', () => {
    const { container: c1 } = render(
      <LocaleProvider>
        <WeekDealsStrip
          deals={[
            {
              id: 'o1',
              type: 'offer',
              title: 'Alleen 1 actie',
              body: '',
              created_at: new Date().toISOString(),
            },
          ]}
          locale="nl-BE"
          onSelectDeal={vi.fn()}
        />
      </LocaleProvider>,
    );
    expect(c1.firstChild).toBeNull();

    const { container: c2 } = render(
      <LocaleProvider>
        <TipsPostsSection
          posts={[]}
          defaultLabel="recipe"
          products={[]}
          allPosts={[]}
          onOpenPost={vi.fn()}
        />
      </LocaleProvider>,
    );
    expect(c2.firstChild).toBeNull();
  });

  it('StudioModulesPanel disables deal toggles with explanation when showPrimeurs is false', () => {
    render(
      <LocaleProvider>
        <StudioModulesPanel
          venueId="v-sober"
          modules={{
            today_deal: false,
            week_deals: false,
            posts_tips: false,
            posts_tips_label: 'tip',
          }}
          isOwner
          showPrimeurs={false}
          onSaved={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId('modules-sober-blocked-hint')).toBeInTheDocument();
    expect(screen.getByTestId('module-toggle-today_deal')).toBeDisabled();
    expect(screen.getByTestId('module-toggle-week_deals')).toBeDisabled();
    expect(screen.getByTestId('module-toggle-posts_tips')).not.toBeDisabled();
  });
});
