import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  fetchAllCategories,
  fetchPublishedCategoryCounts,
  fetchPublishedVenues,
  getLocalSeedCategories,
  normalizeSearch,
  searchPublishedVenues,
  type CategoryRow,
  type PublishedCategoryCount,
  type PublishedVenueSummary,
  type VenueSearchResult,
} from '@/lib/categories';
import {
  DEFAULT_COMPANY_CONTACT,
  DEFAULT_PLAN_PRICING,
  fetchDemoHeroPreview,
  fetchPublicCompanyContact,
  fetchPublicPlanPricing,
  formatWholeEur,
  resolveHeroCardContent,
  type DemoHeroPreview,
  type PublicCompanyContact,
  type PublicPlanPricing,
} from '@/lib/frontpage';
import { OnePigeonIntro } from '@/components/landing/OnePigeonIntro';
import { StreetBackdrop } from '@/components/landing/StreetBackdrop';
import { OntdekDeck } from '@/components/landing/OntdekDeck';
import { DemoRequestForm } from '@/components/landing/DemoRequestForm';
import { LegalModal, type LegalModalKind } from '@/components/landing/LegalModal';
import { OnePigeonTag } from '@/components/OnePigeonTag';
import { InstallPrimoCard } from '@/components/pwa/InstallPrimoCard';
import { TipVenueForm } from '@/components/TipVenueForm';
import { sanitizeCustomerTagline } from '@/lib/venueDetails';

const FALLBACK_DEMO_VENUES: PublishedVenueSummary[] = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    slug: 'cafe-de-linde',
    name: 'Café De Linde',
    category_id: 'local-cafe',
    business_type: 'horeca',
    look_slug: 'bistro',
    accent_color: '#E07A5F',
    tagline: '',
    city: null,
    is_demo: true,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    slug: 'salon-velours',
    name: 'Salon Velours',
    category_id: 'local-kapper',
    business_type: 'appointment',
    look_slug: 'salon',
    accent_color: '#A35D6A',
    tagline: '',
    city: null,
    is_demo: true,
  },
];

const FALLBACK_PUBLISHED_COUNTS: PublishedCategoryCount[] = [
  {
    category_id: 'local-cafe',
    slug: 'cafe',
    name_nl: 'Café',
    name_en: 'Café',
    group_nl: 'Eten & drinken',
    group_en: 'Food & drink',
    look_slug: 'bistro',
    accent_color: '#E07A5F',
    venue_count: 1,
  },
  {
    category_id: 'local-kapper',
    slug: 'kapper',
    name_nl: 'Kapper',
    name_en: 'Hairdresser',
    group_nl: 'Schoonheid & wellness',
    group_en: 'Beauty & wellness',
    look_slug: 'salon',
    accent_color: '#A35D6A',
    venue_count: 1,
  },
];

export interface LandingPageProps {
  prerender?: boolean;
}

export function LandingPage({ prerender = false }: LandingPageProps) {
  const intl = useIntl();
  const { locale, setLocale } = useLocale();
  const [searchParams] = useSearchParams();
  const demoSlugParam = searchParams.get('demo')?.trim() ?? '';

  const logoRef = useRef<HTMLAnchorElement | null>(null);
  const footTagRef = useRef<HTMLAnchorElement | null>(null);

  const [introActive, setIntroActive] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);
  const [scrolledPastHero, setScrolledPastHero] = useState(false);
  const [footerTagInView, setFooterTagInView] = useState(false);
  const [legalModal, setLegalModal] = useState<LegalModalKind>(null);

  const [pricing, setPricing] = useState<PublicPlanPricing>(DEFAULT_PLAN_PRICING);
  const [company, setCompany] = useState<PublicCompanyContact>(DEFAULT_COMPANY_CONTACT);
  const [demoPreview, setDemoPreview] = useState<DemoHeroPreview | null>(null);

  const [allCategories, setAllCategories] = useState<CategoryRow[]>([]);
  const [publishedCategories, setPublishedCategories] = useState<PublishedCategoryCount[]>(() =>
    isSupabaseConfigured ? [] : FALLBACK_PUBLISHED_COUNTS,
  );
  const [venues, setVenues] = useState<PublishedVenueSummary[]>(() =>
    isSupabaseConfigured ? [] : FALLBACK_DEMO_VENUES,
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [townQuery, setTownQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [rpcSearchResults, setRpcSearchResults] = useState<VenueSearchResult[] | null>(null);
  const [searchingVenues, setSearchingVenues] = useState(false);
  const searchSeqRef = useRef(0);
  const [showTipDrawer, setShowTipDrawer] = useState(false);

  // Pause tilt-shift background animation when tab is hidden (§11.2)
  useEffect(() => {
    if (prerender || typeof document === 'undefined') return;
    const onVisibility = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [prerender]);

  // Floating OnePigeon badge visibility (> 560px scroll, hidden when footer badge in view, §11.2.0)
  useEffect(() => {
    if (prerender || typeof window === 'undefined') return;
    const onScroll = () => setScrolledPastHero((window.scrollY || 0) > 560);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && footTagRef.current) {
      io = new IntersectionObserver(
        (entries) => {
          setFooterTagInView(Boolean(entries[0]?.isIntersecting));
        },
        { rootMargin: '0px 0px 80px 0px' },
      );
      io.observe(footTagRef.current);
    }

    return () => {
      window.removeEventListener('scroll', onScroll);
      io?.disconnect();
    };
  }, [prerender]);

  // Load dynamic plans, company contact, and discovery catalog
  useEffect(() => {
    if (prerender) return;
    if (!isSupabaseConfigured) {
      // Parse offline CSV seed asynchronously after first paint so hydration stays fast
      const timer = window.setTimeout(() => {
        setAllCategories(getLocalSeedCategories());
      }, 0);
      return () => window.clearTimeout(timer);
    }
    let active = true;
    void (async () => {
      try {
        const [cats, counts, published, planData, companyData] = await Promise.all([
          fetchAllCategories(),
          fetchPublishedCategoryCounts(),
          fetchPublishedVenues({ limit: 20 }),
          fetchPublicPlanPricing(),
          fetchPublicCompanyContact(),
        ]);
        if (!active) return;
        setAllCategories(cats);
        setPublishedCategories(counts.filter((c) => c.venue_count >= 1));
        setVenues(published);
        setPricing(planData);
        setCompany(companyData);
      } catch {
        // Keep prerendered content usable if network fails.
      }
    })();
    return () => {
      active = false;
    };
  }, [prerender]);

  // Friendly demo hero resolution (?demo={slug}, §11.2.1)
  useEffect(() => {
    if (prerender) return;
    if (!demoSlugParam) {
      setDemoPreview(null);
      return;
    }
    let active = true;
    void (async () => {
      const preview = await fetchDemoHeroPreview(demoSlugParam);
      if (active) setDemoPreview(preview);
    })();
    return () => {
      active = false;
    };
  }, [demoSlugParam, prerender]);

  const heroCard = useMemo(
    () =>
      resolveHeroCardContent(demoPreview, locale, {
        venueLabel: intl.formatMessage({ id: 'landing.heroMsgVenue' }),
        message: intl.formatMessage({ id: 'landing.heroMsgBody' }),
      }),
    [demoPreview, locale, intl],
  );

  // Debounced server-side accent/case-insensitive search over published venues (min 2 chars, max 20)
  useEffect(() => {
    if (prerender || !isSupabaseConfigured) return;
    const qTrim = searchQuery.trim();
    const tTrim = townQuery.trim();
    const seq = ++searchSeqRef.current;

    if (qTrim.length < 2 && tTrim.length < 2) {
      setRpcSearchResults(null);
      setSearchingVenues(false);
      return;
    }

    setSearchingVenues(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        const rows = await searchPublishedVenues({
          query: qTrim,
          town: tTrim || undefined,
          categoryId: selectedCategoryId,
          limit: 20,
        });
        if (seq !== searchSeqRef.current) return;
        setRpcSearchResults(rows);
        setSearchingVenues(false);
      })();
    }, 250);

    return () => {
      window.clearTimeout(timer);
    };
  }, [prerender, searchQuery, townQuery, selectedCategoryId]);

  const catById = useMemo(
    () => new Map(allCategories.map((c) => [c.id, c])),
    [allCategories],
  );

  const visibleVenues = useMemo(() => {
    if (rpcSearchResults !== null) {
      return rpcSearchResults.map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        category_id: r.category_id,
        category_name_nl: r.category_name_nl,
        category_name_en: r.category_name_en,
        accent_color: r.accent_color,
        tagline: '',
        city: r.city,
        is_demo: r.is_demo,
      }));
    }

    const q = normalizeSearch(searchQuery);
    const t = normalizeSearch(townQuery);

    return venues
      .filter((v) => {
        if (selectedCategoryId && v.category_id !== selectedCategoryId) {
          return false;
        }
        if (t) {
          const cityHay = normalizeSearch(v.city ?? '');
          if (!cityHay.includes(t)) return false;
        }
        if (!q) return true;
        const cat = v.category_id ? catById.get(v.category_id) : undefined;
        const hay = normalizeSearch(
          [v.name, v.city ?? '', v.tagline, cat?.name_nl ?? '', cat?.name_en ?? '', cat?.slug ?? ''].join(' '),
        );
        return hay.includes(q);
      })
      .slice(0, 20);
  }, [rpcSearchResults, venues, selectedCategoryId, searchQuery, townQuery, catById]);

  const handleSearchSubmit = (ev: FormEvent) => {
    ev.preventDefault();
  };

  const showFloatingBadge = !introActive && scrolledPastHero && !footerTagInView;

  return (
    <div className={`primo-lp${introActive ? ' primo-lp--wait' : ''}`}>
      <StreetBackdrop paused={tabHidden || introActive} prerender={prerender} />
      <OnePigeonIntro logoRef={logoRef} disabled={prerender} onStateChange={setIntroActive} />

      <div className="primo-lp-content">
      {/* Top Hero over fixed street backdrop (P21 §2) */}
      <div className="primo-lp-hero-wrap">
        <div className="primo-lp-header-bar">
        <header className="primo-lp-container primo-lp-header">
          <a
            href="#top"
            ref={logoRef}
            className="primo-lp-logo"
            data-testid="nav-home"
            style={{ opacity: introActive ? 0 : 1 }}
          >
            primo<span className="primo-lp-accent-dot">.</span>
          </a>

          <nav
            aria-label={intl.formatMessage({ id: 'landing.navMain' })}
            className="primo-lp-nav"
          >
            <a href="#zaken" className="primo-lp-nav-link">
              <FormattedMessage id="landing.forVenues" />
            </a>
            <a href="#zoek" className="primo-lp-nav-link">
              <FormattedMessage id="landing.navDiscover" />
            </a>
            <Link to="/sectoren" className="primo-lp-nav-link">
              <FormattedMessage id="sectors.navLabel" />
            </Link>
            <button
              type="button"
              className="primo-lp-btn primo-lp-btn--lang"
              onClick={() => setLocale(locale === 'nl-BE' ? 'en' : 'nl-BE')}
              aria-label={intl.formatMessage({ id: 'me.language' })}
            >
              {locale === 'nl-BE' ? 'EN' : 'NL'}
            </button>
            <Link to="/login" className="primo-lp-btn primo-lp-btn--outline">
              <FormattedMessage id="landing.login" />
            </Link>
          </nav>
        </header>
        </div>

        <section id="top" className="primo-lp-container primo-lp-hero">
          <div className="primo-lp-hero-copy">
            <p className="primo-lp-kicker">
              <FormattedMessage id="landing.heroKicker" />
            </p>
            <h1 className="primo-lp-h1">
              <FormattedMessage id="landing.heroTitle" />
            </h1>
            <p className="primo-lp-lead">
              <FormattedMessage id="landing.heroSubtitle" />
            </p>
            <div className="primo-lp-hero-actions">
              <a href="#zoek" className="primo-lp-btn primo-lp-btn--dark">
                <FormattedMessage id="landing.findVenue" />
              </a>
              <a href="#zaken" className="primo-lp-btn primo-lp-btn--outline">
                <FormattedMessage id="landing.forVenues" />
              </a>
            </div>
          </div>

          <div className="primo-lp-hero-visual-col">
            <div className="primo-lp-hero-visual" data-testid="landing-hero-visual">
              <picture className="primo-lp-hero-picture" data-testid="landing-hero-picture">
                <source srcSet="/achtergrond/straat-pin.webp" type="image/webp" />
                <img
                  src="/achtergrond/straat-pin.jpg"
                  alt={intl.formatMessage({ id: 'landing.heroIllustrationAlt' })}
                  width={1200}
                  height={904}
                  loading="eager"
                  decoding="async"
                  className="primo-lp-hero-img"
                  data-testid="landing-hero-img"
                />
              </picture>

              <div className="primo-lp-hero-msg" data-testid="landing-hero-card">
                <span className="primo-lp-hero-msg-meta">
                  {heroCard.venueLabel} · <FormattedMessage id="landing.heroMsgTime" />
                </span>
                <span className="primo-lp-hero-msg-body">{heroCard.message}</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <main>
        {/* Voor klanten (#klanten): 4 cards directly under hero over street backdrop */}
        <section
          id="klanten"
          className="primo-lp-section primo-lp-customers"
          data-testid="landing-customers-section"
        >
          <div className="primo-lp-container primo-stack" style={{ gap: 22 }}>
            <div className="primo-lp-customers-header">
              <h2 className="primo-lp-h2">
                <FormattedMessage id="landing.forCustomers" />
              </h2>
            </div>

            <div className="primo-lp-customers-grid">
              {(
                [
                  [1, 'landing.customersCard1Title', 'landing.customersCard1Body'],
                  [2, 'landing.customersCard2Title', 'landing.customersCard2Body'],
                  [3, 'landing.customersCard3Title', 'landing.customersCard3Body'],
                  [4, 'landing.customersCard4Title', 'landing.customersCard4Body'],
                ] as const
              ).map(([n, titleKey, bodyKey]) => (
                <article
                  key={n}
                  className="primo-lp-customer-card"
                  data-testid={`landing-customer-card-${n}`}
                >
                  <h3 className="primo-lp-h3">
                    <FormattedMessage id={titleKey} />
                  </h3>
                  <p className="primo-lp-customer-card-body">
                    <FormattedMessage id={bodyKey} />
                  </p>
                </article>
              ))}
            </div>

            <p className="primo-lp-customers-closing" data-testid="landing-customers-closing">
              <FormattedMessage id="landing.customersClosing" />
            </p>
          </div>
        </section>

        {/* P10: "Installeer Primo" (only when the browser can install, or iPhone Safari hint) */}
        <InstallPrimoCard containerClassName="primo-lp-container primo-lp-install" />

        {/* Ontdek Primo — 2x9 Flip Card Decks (§11.2, design/landing/ontdek.html) */}
        <OntdekDeck />

        {/* Voor ondernemers (#zaken): 3 benefits, dynamic plans (§7.9), founders banner, demo form */}
        <section id="zaken" className="primo-lp-section primo-lp-section--dark">
          <div className="primo-lp-container primo-stack" style={{ gap: 36 }}>
            <div className="primo-stack" style={{ gap: 14 }}>
              <h2 className="primo-lp-h2" style={{ maxWidth: '18em' }}>
                <FormattedMessage id="landing.benefitsTitle" />
              </h2>
              <p className="primo-lp-lead primo-lp-lead--dark" data-testid="landing-venues-intro">
                <FormattedMessage id="landing.forVenuesIntro" />
              </p>
            </div>

            <div className="primo-lp-grid-3">
              <article className="primo-lp-benefit">
                <h3 className="primo-lp-h3">
                  <FormattedMessage id="landing.benefitStamgastTitle" />
                </h3>
                <p>
                  <FormattedMessage id="landing.benefitStamgastBody" />
                </p>
              </article>
              <article className="primo-lp-benefit">
                <h3 className="primo-lp-h3">
                  <FormattedMessage id="landing.benefitPrimeurTitle" />
                </h3>
                <p>
                  <FormattedMessage id="landing.benefitPrimeurBody" />
                </p>
              </article>
              <article className="primo-lp-benefit">
                <h3 className="primo-lp-h3">
                  <FormattedMessage id="landing.benefitOrderCodeTitle" />
                </h3>
                <p>
                  <FormattedMessage id="landing.benefitOrderCodeBody" />
                </p>
              </article>
            </div>

            <div className="primo-stack" style={{ gap: 16 }}>
              <div className="primo-row" style={{ alignItems: 'baseline', gap: 12 }}>
                <h2 className="primo-lp-h2" style={{ fontSize: 'clamp(26px, 3vw, 36px)' }}>
                  <FormattedMessage id="landing.pricesTitle" />
                </h2>
                <span style={{ fontSize: 15, color: '#D9CDB8' }}>
                  <FormattedMessage
                    id={pricing.provisional ? 'landing.pricesProvisional' : 'landing.pricesNote'}
                  />
                </span>
              </div>

              <p style={{ margin: 0, color: '#D9CDB8', maxWidth: '58ch' }}>
                <FormattedMessage id="landing.trialLine" />
              </p>

              <div className="primo-lp-grid-3">
                <div className="primo-lp-plan-card">
                  <strong>
                    <FormattedMessage id="landing.planStartName" />
                  </strong>
                  <span className="primo-lp-plan-price">
                    {formatWholeEur(pricing.start_idea_cents)}{' '}
                    <small>→ {formatWholeEur(pricing.start_active_cents)}</small>
                  </span>
                  <span style={{ color: '#D9CDB8' }}>
                    <FormattedMessage id="landing.planStartBody" />
                  </span>
                </div>

                <div className="primo-lp-plan-card">
                  <strong>
                    <FormattedMessage id="landing.planBasisName" />
                  </strong>
                  <span className="primo-lp-plan-price">
                    {formatWholeEur(pricing.basis_cents)}
                    <small>
                      <FormattedMessage id="landing.perMonth" />
                    </small>
                  </span>
                  <span style={{ color: '#D9CDB8' }}>
                    <FormattedMessage id="landing.planBasisBody" />
                  </span>
                </div>

                <div className="primo-lp-plan-card primo-lp-plan-card--featured">
                  <strong>
                    <FormattedMessage id="landing.planProName" />
                  </strong>
                  <span className="primo-lp-plan-price">
                    {formatWholeEur(pricing.pro_cents)}
                    <small>
                      <FormattedMessage id="landing.perMonth" />
                    </small>
                  </span>
                  <span>
                    <FormattedMessage id="landing.planProBody" />
                  </span>
                </div>
              </div>

              <div className="primo-lp-founders">
                <span style={{ fontWeight: 600, fontSize: 17, maxWidth: '38em' }}>
                  <FormattedMessage id="landing.foundersOffer" />
                </span>
                <a href="#demo" className="primo-lp-btn primo-lp-btn--dark">
                  <FormattedMessage id="landing.requestDemo" />
                </a>
              </div>
            </div>

            {/* "Vraag een demo" form -> prospects (§11.2) */}
            <DemoRequestForm />
          </div>
        </section>

        {/* Primo Start band (#starters, §11.2 & §11.2.0 inline SVG tiles) */}
        <section id="starters" className="primo-lp-section primo-lp-section--sand">
          <div className="primo-lp-container primo-stack" style={{ gap: 24 }}>
            <p className="primo-lp-kicker">
              <FormattedMessage id="landing.dreamKicker" />
            </p>
            <h2 className="primo-lp-h2" style={{ maxWidth: '17em' }}>
              <FormattedMessage id="landing.dreamTitle" />
            </h2>
            <p className="primo-lp-lead" style={{ maxWidth: '40em' }}>
              <FormattedMessage id="landing.dreamBody" />
            </p>

            <div className="primo-lp-starter-layout">
              <ol className="primo-lp-starter-steps">
                {(
                  [
                    [1, 'landing.dreamPhaseIdea', 'landing.dreamPhaseIdeaBody'],
                    [2, 'landing.dreamPhasePractice', 'landing.dreamPhasePracticeBody'],
                    [3, 'landing.dreamPhaseActive', 'landing.dreamPhaseActiveBody'],
                    [4, 'landing.dreamPhaseGrowth', 'landing.dreamPhaseGrowthBody'],
                  ] as const
                ).map(([n, titleKey, bodyKey]) => (
                  <li key={n} className="primo-lp-step-card">
                    <span
                      style={{
                        fontFamily: 'var(--font-heading)',
                        fontWeight: 700,
                        fontSize: 14,
                        color: 'var(--lp-accent)',
                      }}
                    >
                      <FormattedMessage id="landing.dreamStep" values={{ n }} />
                    </span>
                    <strong style={{ fontFamily: 'var(--font-heading)', fontSize: 21 }}>
                      <FormattedMessage id={titleKey} />
                    </strong>
                    <span style={{ color: 'var(--lp-muted)', fontSize: 15 }}>
                      <FormattedMessage id={bodyKey} />
                    </span>
                  </li>
                ))}
              </ol>

              {/* Florist dream page preview with 6 inline SVG tiles (§11.2.0) */}
              <figure className="primo-lp-dream-card">
                <div className="primo-lp-dream-tiles" aria-hidden="true">
                  <div className="primo-lp-dream-tile primo-lp-dream-tile--lg" style={{ background: '#E9B44C' }}>
                    <svg viewBox="0 0 64 64" width="66%" height="66%" fill="none" stroke="#FFFDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M32 33 L24 22" />
                      <path d="M32 33 L33 17" />
                      <path d="M32 33 L42 22" />
                      <circle cx="22" cy="19" r="6" />
                      <circle cx="22" cy="19" r="1.8" />
                      <circle cx="33" cy="13" r="6.5" />
                      <circle cx="33" cy="13" r="2" />
                      <circle cx="44" cy="19" r="5.5" />
                      <circle cx="44" cy="19" r="1.6" />
                      <path d="M20 33 H44 L34 58 H30 Z" />
                    </svg>
                  </div>
                  <div className="primo-lp-dream-tile" style={{ background: '#81B29A' }}>
                    <svg viewBox="0 0 64 64" width="62%" height="62%" fill="none" stroke="#FFFDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M32 58 V31" />
                      <path d="M32 49 Q19 48 16 36 Q28 37 32 49" />
                      <path d="M32 44 Q43 43 46 33 Q36 34 32 44" />
                      <path d="M22 12 Q21 31 32 31 Q43 31 42 12 L37 18 L32 10 L27 18 Z" />
                    </svg>
                  </div>
                  <div className="primo-lp-dream-tile" style={{ background: '#E07A5F' }}>
                    <svg viewBox="0 0 64 64" width="62%" height="62%" fill="none" stroke="#FFFDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <circle cx="32" cy="32" r="5" />
                      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                        <ellipse key={deg} cx="32" cy="17" rx="4" ry="8.5" transform={`rotate(${deg} 32 32)`} />
                      ))}
                    </svg>
                  </div>
                  <div className="primo-lp-dream-tile" style={{ background: '#B5838D' }}>
                    <svg viewBox="0 0 64 64" width="62%" height="62%" fill="none" stroke="#FFFDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 56 Q30 36 46 8" />
                      <path d="M24 46 Q12 44 10 34 Q22 35 24 46" />
                      <path d="M28 39 Q38 40 42 31 Q31 30 28 39" />
                      <path d="M33 30 Q22 27 22 17 Q32 20 33 30" />
                    </svg>
                  </div>
                  <div className="primo-lp-dream-tile" style={{ background: '#F2CC8F' }}>
                    <svg viewBox="0 0 64 64" width="62%" height="62%" fill="none" stroke="#7A4E16" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M30 33 Q27 22 20 15" />
                      <path d="M34 33 Q37 24 44 17" />
                      <path d="M32 33 V12" />
                      <circle cx="18" cy="13" r="4" />
                      <circle cx="32" cy="9" r="4" />
                      <circle cx="46" cy="15" r="4" />
                      <path d="M23 33 H41 L38 56 H26 Z" />
                    </svg>
                  </div>
                  <div className="primo-lp-dream-tile" style={{ background: '#6D9DC5' }}>
                    <svg viewBox="0 0 64 64" width="62%" height="62%" fill="none" stroke="#FFFDF8" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M17 30 H39 V50 Q39 54 35 54 H21 Q17 54 17 50 Z" />
                      <path d="M21 30 Q28 16 35 30" />
                      <path d="M39 38 L52 26" />
                      <path d="M49 23 L55 29" />
                    </svg>
                  </div>
                </div>

                <span className="primo-lp-kicker" style={{ fontSize: 12 }}>
                  <FormattedMessage id="dream.myDream" />
                </span>
                <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: 19, lineHeight: 1.2 }}>
                  <FormattedMessage id="landing.dreamPreviewQuote" />
                </span>
                <span style={{ fontSize: 14, color: 'var(--lp-muted)' }}>
                  <FormattedMessage id="landing.dreamPreviewPrice" /> ·{' '}
                  <strong>
                    <FormattedMessage id="dream.notStarted" />
                  </strong>
                </span>
                <Link
                  to="/signup"
                  className="primo-lp-btn"
                  style={{ background: 'var(--lp-accent)', color: '#FFFFFF', width: '100%' }}
                >
                  <FormattedMessage id="dream.follow" />
                </Link>
                <figcaption style={{ fontSize: 12, color: 'var(--lp-kicker)' }}>
                  <FormattedMessage id="landing.dreamPreviewNote" />
                </figcaption>
              </figure>
            </div>

            <div className="primo-row" style={{ gap: 16 }}>
              <Link to="/signup" className="primo-lp-btn primo-lp-btn--dark">
                <FormattedMessage id="landing.dreamCta" />
              </Link>
              <span style={{ fontSize: 15, color: 'var(--lp-muted)' }}>
                <FormattedMessage id="landing.dreamPriceNote" />
              </span>
            </div>
          </div>
        </section>

        {/* Idea-bank fictional stories (§11.2) */}
        <section className="primo-lp-section primo-lp-section--cream">
          <div className="primo-lp-container primo-stack" style={{ gap: 22 }}>
            <h2 className="primo-lp-h2">
              <FormattedMessage id="landing.storiesTitle" />
            </h2>
            <p style={{ margin: '-10px 0 0', fontSize: 14, color: 'var(--lp-kicker)' }}>
              <FormattedMessage id="landing.storiesNote" />
            </p>
            <div className="primo-lp-grid-3">
              <article className="primo-lp-story-card">
                <h3 className="primo-lp-h3">
                  <FormattedMessage id="landing.story1Title" />
                </h3>
                <p style={{ margin: 0, color: 'var(--lp-muted)' }}>
                  <FormattedMessage id="landing.story1Body" />
                </p>
              </article>
              <article className="primo-lp-story-card">
                <h3 className="primo-lp-h3">
                  <FormattedMessage id="landing.story2Title" />
                </h3>
                <p style={{ margin: 0, color: 'var(--lp-muted)' }}>
                  <FormattedMessage id="landing.story2Body" />
                </p>
              </article>
              <article className="primo-lp-story-card">
                <h3 className="primo-lp-h3">
                  <FormattedMessage id="landing.story3Title" />
                </h3>
                <p style={{ margin: 0, color: 'var(--lp-muted)' }}>
                  <FormattedMessage id="landing.story3Body" />
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* Lower Section: Ontdek je buurt + Footer over street backdrop */}
        <div className="primo-lp-lower">

          <section id="zoek" className="primo-lp-section">
            <div className="primo-lp-container primo-stack" style={{ gap: 20 }}>
              <h2 className="primo-lp-h2">
                <FormattedMessage id="landing.findVenue" />
              </h2>
              <p className="primo-lp-lead" style={{ maxWidth: '40em' }}>
                <FormattedMessage id="landing.discoverIntro" />
              </p>

              <form onSubmit={handleSearchSubmit} className="primo-lp-search-form">
                <label className="primo-lp-field">
                  <span>
                    <FormattedMessage id="landing.searchTown" />
                  </span>
                  <input
                    type="text"
                    className="primo-lp-input"
                    data-testid="landing-town-input"
                    value={townQuery}
                    onChange={(ev) => setTownQuery(ev.target.value)}
                    placeholder={intl.formatMessage({ id: 'landing.searchTownPlaceholder' })}
                  />
                </label>

                <label className="primo-lp-field">
                  <span>
                    <FormattedMessage id="landing.searchWhat" />
                  </span>
                  <input
                    id="landing-search-input"
                    type="search"
                    className="primo-lp-input"
                    data-testid="landing-search-input"
                    value={searchQuery}
                    onChange={(ev) => setSearchQuery(ev.target.value)}
                    placeholder={intl.formatMessage({ id: 'landing.searchWhatPlaceholder' })}
                  />
                </label>

                <button type="submit" className="primo-lp-btn primo-lp-btn--dark">
                  <FormattedMessage id="landing.searchButton" />
                </button>
              </form>

              {/* Only categories with >= 1 published venue (§11) */}
              {publishedCategories.length > 0 && (
                <div
                  className="primo-row"
                  role="group"
                  aria-label={intl.formatMessage({ id: 'sectors.navLabel' })}
                >
                  <button
                    type="button"
                    className={`primo-chip${selectedCategoryId === null ? ' primo-chip--active' : ''}`}
                    data-testid="landing-category-filter-all"
                    aria-pressed={selectedCategoryId === null}
                    onClick={() => setSelectedCategoryId(null)}
                  >
                    <FormattedMessage id="sectors.allStatuses" />
                  </button>
                  {publishedCategories.map((cat) => (
                    <button
                      key={cat.category_id}
                      type="button"
                      className={`primo-chip${selectedCategoryId === cat.category_id ? ' primo-chip--active' : ''}`}
                      data-testid={`landing-category-filter-${cat.slug}`}
                      aria-pressed={selectedCategoryId === cat.category_id}
                      onClick={() =>
                        setSelectedCategoryId((prev) => (prev === cat.category_id ? null : cat.category_id))
                      }
                    >
                      <span
                        className="primo-cat-swatch"
                        style={{ backgroundColor: cat.accent_color }}
                        aria-hidden="true"
                      />
                      {locale === 'en' && cat.name_en ? cat.name_en : cat.name_nl} ({cat.venue_count})
                    </button>
                  ))}
                </div>
              )}

              {searchingVenues ? (
                <p style={{ margin: 0, fontSize: 14, color: 'var(--lp-muted)' }} role="status">
                  <FormattedMessage id="search.loading" />
                </p>
              ) : visibleVenues.length === 0 ? (
                <div className="primo-lp-venue-card primo-stack" data-testid="landing-empty-results">
                  <p style={{ margin: 0, fontWeight: 700 }}>
                    <FormattedMessage id="landing.searchEmpty" />
                  </p>
                  <p style={{ margin: 0 }}>
                    <FormattedMessage id="landing.tipBody" />
                  </p>
                  <TipVenueForm categories={allCategories} initialBusinessName={searchQuery} compact />
                </div>
              ) : (
                <div className="primo-grid-2">
                  {visibleVenues.map((venue) => {
                    const cat = venue.category_id ? catById.get(venue.category_id) : undefined;
                    const categoryLabel =
                      locale === 'en'
                        ? (venue.category_name_en?.trim() || cat?.name_en?.trim() || venue.category_name_nl || cat?.name_nl || '')
                        : (venue.category_name_nl?.trim() || cat?.name_nl?.trim() || '');
                    const swatchColor = venue.accent_color || cat?.accent_color || '#E07A5F';
                    return (
                      <article
                        key={venue.slug}
                        className="primo-lp-venue-card"
                        data-testid={`landing-venue-card-${venue.slug}`}
                      >
                        <h3 className="primo-lp-h3">
                          {venue.name}
                          {venue.is_demo && (
                            <span className="primo-badge" style={{ marginLeft: 8 }}>
                              <FormattedMessage id="mvp.demoBadge" />
                            </span>
                          )}
                        </h3>
                        {(categoryLabel || venue.city) && (
                          <p
                            className="primo-row"
                            style={{
                              margin: 0,
                              fontSize: 13.5,
                              color: 'var(--lp-muted)',
                              gap: 6,
                              alignItems: 'center',
                              flexWrap: 'wrap',
                            }}
                          >
                            {categoryLabel && (
                              <span
                                className="primo-cat-swatch"
                                style={{ backgroundColor: swatchColor }}
                                aria-hidden="true"
                              />
                            )}
                            {categoryLabel && <span>{categoryLabel}</span>}
                            {categoryLabel && venue.city && <span aria-hidden="true">·</span>}
                            {venue.city && <span>{venue.city}</span>}
                          </p>
                        )}
                        {sanitizeCustomerTagline(venue.tagline) && (
                          <p style={{ margin: 0, fontSize: 14 }}>
                            {sanitizeCustomerTagline(venue.tagline)}
                          </p>
                        )}
                        <div>
                          <Link
                            to={`/v/${venue.slug}`}
                            className="primo-lp-btn primo-lp-btn--outline"
                            data-testid={`venue-search-open-${venue.slug}`}
                          >
                            <FormattedMessage id="search.viewVenue" />
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <p style={{ margin: 0, fontSize: 15 }}>
                <FormattedMessage id="landing.tipLine" />{' '}
                <button
                  type="button"
                  className="primo-lp-link-btn"
                  onClick={() => setShowTipDrawer((v) => !v)}
                >
                  <FormattedMessage id="landing.tipCta" />
                </button>{' '}
                ·{' '}
                <Link to="/gsm" data-testid="landing-install-help-link" style={{ fontWeight: 600 }}>
                  <FormattedMessage id="landing.howToInstall" />
                </Link>
              </p>

              {showTipDrawer && (
                <div id="tip-een-zaak" className="primo-lp-venue-card">
                  <TipVenueForm categories={allCategories} />
                </div>
              )}
            </div>
          </section>

          {/* Footer with OnePigeon legal details (§11.2, §11.1.1, §11.2.0) */}
          <footer className="primo-lp-container primo-lp-footer" data-testid="landing-footer">
            <div className="primo-stack" style={{ gap: 4 }}>
              <span
                style={{
                  fontFamily: 'var(--font-heading)',
                  fontWeight: 700,
                  fontSize: 20,
                  color: 'var(--lp-ink)',
                }}
              >
                primo<span className="primo-lp-accent-dot">.</span>
              </span>
              <span
                style={{
                  fontSize: 13,
                  letterSpacing: '0.2em',
                  textTransform: 'uppercase',
                  color: 'var(--lp-kicker)',
                }}
              >
                <FormattedMessage id="landing.motto" />
              </span>
              <span>
                <FormattedMessage id="landing.tradeName" /> ·{' '}
                <FormattedMessage id="company.address" />
              </span>
              <span>
                <FormattedMessage
                  id="landing.companyNumber"
                  values={{ number: company.vat_number }}
                />
              </span>
              <span>
                <FormattedMessage id="company.contactLine" />
                {company.contact_email ? ` · ${company.contact_email}` : ''}
              </span>
            </div>

            <nav
              aria-label={intl.formatMessage({ id: 'landing.navLegal' })}
              className="primo-lp-footer-legal"
            >
              <button
                type="button"
                className="primo-lp-link-btn"
                onClick={() => setLegalModal('privacy')}
              >
                <FormattedMessage id="landing.privacyPolicy" />
              </button>
              <button
                type="button"
                className="primo-lp-link-btn"
                onClick={() => setLegalModal('terms')}
              >
                <FormattedMessage id="landing.terms" />
              </button>
              <button
                type="button"
                className="primo-lp-link-btn"
                onClick={() => setLegalModal('cookies')}
              >
                <FormattedMessage id="landing.cookieSettings" />
              </button>
              <button
                type="button"
                className="primo-lp-link-btn"
                onClick={() => setLocale(locale === 'nl-BE' ? 'en' : 'nl-BE')}
              >
                <FormattedMessage id="landing.switchLanguage" />
              </button>
            </nav>

            <div style={{ alignSelf: 'flex-end', marginLeft: 'auto' }}>
              <OnePigeonTag ref={footTagRef} testId="onepigeon-footer-badge" />
            </div>
          </footer>
        </div>
      </main>

      {/* Floating OnePigeon badge: fixed bottom-left, appears after hero, hides when footer tag visible (§11.2.0) */}
      <OnePigeonTag
        variant="floating"
        visible={showFloatingBadge}
        testId="onepigeon-floating-badge"
      />

      <LegalModal kind={legalModal} company={company} onClose={() => setLegalModal(null)} />
      </div>
    </div>
  );
}
