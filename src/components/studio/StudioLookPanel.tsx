import { useMemo, useState, type ChangeEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  BACKGROUND_PHOTO_MAX_PX,
  uploadBackgroundWebp,
  uploadResponsiveWebp,
} from '@/lib/imageResize';
import { FocalPointPicker } from '@/components/studio/FocalPointPicker';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import type { PhotoFilterChoice } from '@/lib/photoFilterSession';
import { formatPriceCents, type ProductRow, type ServiceRow } from '@/lib/bookingCore';
import type { CategoryTone } from '@/lib/categories';
import {
  computeOnAccent,
  isValidCustomAccent,
  normalizeHex,
  resolveAccentText,
} from '@/lib/contrast';
import {
  ALL_LOOKS,
  COLOR_SCHEMES,
  DEFAULT_LOOK_SLUG,
  STANDARD_LOOKS,
  getLookBySlug,
  isLookAllowedForVenue,
  isSoberVenue,
  isStarterPreActive,
  normalizeBgClarityMode,
  resolveBusinessTypeCtas,
  resolveEffectiveLookSlug,
  type LookBackgroundMode,
  type LookBgClarityMode,
  type LookEdgesMode,
  type LookGlareMode,
  type LookGroup,
  type NormalizedLook,
  type VenueLookSettings,
} from '@/lib/looks';
import { LookProvider } from '@/components/looks/LookProvider';
import { LookHubRenderer, type HubListRow } from '@/components/looks/LookHubRenderer';

export interface StudioLookVenue {
  id: string;
  slug: string;
  name: string;
  business_type?: string;
  look_slug?: string | null;
  accent_color?: string | null;
  cover_url?: string | null;
  cover_focal_x?: number | null;
  cover_focal_y?: number | null;
  tagline?: string | null;
  tone?: CategoryTone | null;
  plan?: string | null;
  draft_config?: Record<string, unknown> | null;
  published_config?: Record<string, unknown> | null;
}

export interface StudioLookPanelProps {
  venue: StudioLookVenue;
  categorySlug?: string | null;
  lookSettings: VenueLookSettings;
  products: ProductRow[];
  services: ServiceRow[];
  onSaved: () => Promise<void> | void;
}

const DEMO_LOOK_GROUPS: ReadonlyArray<{ key: LookGroup; labelId: string }> = [
  { key: 'speels', labelId: 'looks.group.speels' },
  { key: 'stoer', labelId: 'looks.group.stoer' },
  { key: 'elegant', labelId: 'looks.group.elegant' },
  { key: 'rust', labelId: 'looks.group.rust' },
];

export function StudioLookPanel({
  venue,
  categorySlug = null,
  lookSettings,
  products,
  services,
  onSaved,
}: StudioLookPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const rawStarterPhase =
    typeof venue.draft_config?.starter_phase === 'string'
      ? venue.draft_config.starter_phase
      : typeof venue.published_config?.starter_phase === 'string'
        ? venue.published_config.starter_phase
        : null;
  const isStarter = Boolean(venue.draft_config?.is_starter) || venue.plan === 'start';
  const policy = {
    tone: venue.tone ?? 'normal',
    isStarter,
    starterPhase: rawStarterPhase,
  };

  const soberLocked = isSoberVenue(policy);
  const starterLocked = isStarterPreActive(policy);

  const initialDraft = lookSettings.draft;
  const [selectedSlug, setSelectedSlug] = useState<string>(() =>
    resolveEffectiveLookSlug(
      initialDraft?.look_slug ?? venue.look_slug ?? DEFAULT_LOOK_SLUG,
      policy,
    ),
  );
  const [accentInput, setAccentInput] = useState<string>(
    () =>
      normalizeHex(initialDraft?.accent_color ?? venue.accent_color ?? '') ??
      getLookBySlug(venue.look_slug).accentDefault,
  );
  const [coverUrl, setCoverUrl] = useState<string | null>(
    () => initialDraft?.cover_url ?? venue.cover_url ?? null,
  );
  const [clearCover, setClearCover] = useState(false);
  const [focalX, setFocalX] = useState<number>(
    () => Number(initialDraft?.cover_focal_x ?? venue.cover_focal_x ?? 0.5),
  );
  const [focalY, setFocalY] = useState<number>(
    () => Number(initialDraft?.cover_focal_y ?? venue.cover_focal_y ?? 0.5),
  );
  const [scheme, setScheme] = useState<string | null>(
    () => initialDraft?.scheme ?? lookSettings.scheme ?? null,
  );
  const [glare, setGlare] = useState<LookGlareMode>(
    () => initialDraft?.glare ?? lookSettings.glare ?? 'random',
  );
  const [background, setBackground] = useState<LookBackgroundMode>(
    () => initialDraft?.background ?? lookSettings.background ?? 'foto',
  );
  const [bgMode, setBgMode] = useState<LookBgClarityMode>(() =>
    normalizeBgClarityMode(initialDraft?.bg_mode ?? lookSettings.bg_mode ?? 'sfeer'),
  );
  const [bgImageUrl, setBgImageUrl] = useState<string | null>(
    () => initialDraft?.bg_image_url ?? lookSettings.bg_image_url ?? null,
  );
  const [clearBgImage, setClearBgImage] = useState(false);
  const [bgFocalX, setBgFocalX] = useState<number>(
    () => Number(initialDraft?.bg_focal_x ?? lookSettings.bg_focal_x ?? 0.5),
  );
  const [bgFocalY, setBgFocalY] = useState<number>(
    () => Number(initialDraft?.bg_focal_y ?? lookSettings.bg_focal_y ?? 0.5),
  );
  const [bgCandidates, setBgCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [bgFilterChoice, setBgFilterChoice] = useState<PhotoFilterChoice>('plain');
  const [bgOwnConfirmed, setBgOwnConfirmed] = useState(false);
  const [showBgOwnError, setShowBgOwnError] = useState(false);
  const [edges, setEdges] = useState<LookEdgesMode>(
    () => initialDraft?.edges ?? lookSettings.edges ?? 'spin',
  );
  const [motifs, setMotifs] = useState<boolean>(
    () => (initialDraft?.motifs ?? lookSettings.motifs) !== false,
  );

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeLook = useMemo(() => getLookBySlug(selectedSlug), [selectedSlug]);
  const isStandardLegacyLook = activeLook.group === 'standard';
  const normalizedAccent = normalizeHex(accentInput);
  const accentValid = !isStandardLegacyLook
    ? true
    : Boolean(normalizedAccent && isValidCustomAccent(normalizedAccent));
  const onAccentInfo = normalizedAccent
    ? computeOnAccent(normalizedAccent)
    : computeOnAccent(activeLook.accentDefault);
  const accentTextCheck = normalizedAccent
    ? resolveAccentText(normalizedAccent, activeLook.tokens.surface, activeLook.tokens.text)
    : null;

  const isHoreca = (venue.business_type ?? 'horeca') === 'horeca';
  const ctas = resolveBusinessTypeCtas(venue.business_type, policy);

  const previewRows: HubListRow[] = useMemo(() => {
    if (isHoreca && products.length > 0) {
      return products.slice(0, 3).map((p) => ({
        id: p.id,
        name: p.name,
        subtitle: p.description || undefined,
        price: formatPriceCents(p.base_price_cents, locale),
      }));
    }
    if (services.length > 0) {
      return services.slice(0, 3).map((s) => ({
        id: s.id,
        name: s.name,
        subtitle: `${s.duration_min} min`,
        price: s.price_cents > 0 ? formatPriceCents(s.price_cents, locale) : undefined,
      }));
    }
    return [];
  }, [isHoreca, products, services, locale]);

  const handleSelectLook = (slug: string) => {
    if (!isLookAllowedForVenue(slug, policy)) return;
    setSelectedSlug(slug);
    const nextLook = getLookBySlug(slug);
    if (!nextLook.premium) {
      setAccentInput(nextLook.accentDefault);
    }
    setFeedback(null);
    setError(null);
  };

  const persistLook = async (
    mode: 'draft' | 'publish',
    overrides?: { scheme?: string | null; slug?: string },
  ) => {
    const targetSlug = overrides?.slug ?? selectedSlug;
    const targetLook = getLookBySlug(targetSlug);
    const usesCustomAccent = targetLook.group === 'standard';
    const targetAccent = usesCustomAccent
      ? normalizedAccent
      : (normalizeHex(targetLook.tokens.accent) ?? '#1A1A1A');

    if (usesCustomAccent && (!targetAccent || !isValidCustomAccent(targetAccent))) {
      setError(intl.formatMessage({ id: 'looks.contrastTooLow' }));
      return;
    }

    if (bgCandidates && !bgOwnConfirmed) {
      setShowBgOwnError(true);
      setError(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSaving(true);
    setError(null);
    setShowBgOwnError(false);
    setFeedback(null);

    let finalBgUrl = clearBgImage ? null : bgImageUrl;
    if (bgCandidates) {
      try {
        const chosen = bgFilterChoice === 'cartoon' ? 'cartoon' : 'plain';
        const blob = await bgCandidates.getBlobForChoice(chosen);
        finalBgUrl = await uploadBackgroundWebp(supabase, venue.id, blob);
        setBgImageUrl(finalBgUrl);
        setClearBgImage(false);
        setBgCandidates(null);
        setBgOwnConfirmed(false);
      } catch {
        setSaving(false);
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const nextScheme = overrides && 'scheme' in overrides ? overrides.scheme : scheme;
    const { error: rpcErr } = await supabase.rpc('save_look', {
      p_venue_id: venue.id,
      p_look_slug: targetSlug,
      p_accent_color: targetAccent,
      p_cover_url: clearCover ? null : coverUrl,
      p_clear_cover: clearCover,
      p_focal_x: Number(focalX.toFixed(3)),
      p_focal_y: Number(focalY.toFixed(3)),
      p_scheme: nextScheme || null,
      p_glare: glare,
      p_background: background,
      p_edges: edges,
      p_mode: mode,
      p_motifs: motifs,
      p_bg_mode: bgMode,
      p_bg_image_url: finalBgUrl,
      p_clear_bg_image: clearBgImage && !finalBgUrl,
      p_bg_focal_x: Number(bgFocalX.toFixed(3)),
      p_bg_focal_y: Number(bgFocalY.toFixed(3)),
    });

    setSaving(false);
    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setFeedback(
      intl.formatMessage({
        id: mode === 'draft' ? 'looks.draftSaved' : 'looks.publishedToast',
      }),
    );
    await onSaved();
  };

  const handleSelectScheme = async (schemeKey: string) => {
    setScheme(schemeKey);
    await persistLook('publish', { scheme: schemeKey });
  };

  const handleCoverUpload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setFeedback(null);
    try {
      const publicUrl = await uploadResponsiveWebp(supabase, venue.id, 'cover', file);
      setCoverUrl(publicUrl);
      setClearCover(false);
      setFocalX(0.5);
      setFocalY(0.5);
      setFeedback(intl.formatMessage({ id: 'looks.coverUploaded' }));
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setUploading(false);
      ev.target.value = '';
    }
  };

  return (
    <section className="primo-card primo-card--calm primo-stack" data-testid="studio-look-panel">
      <div className="primo-stack" style={{ gap: 6 }}>
        <h1 className="primo-heading">
          <FormattedMessage id="looks.choose" />
        </h1>
        <p style={{ margin: 0, fontSize: 14 }}>
          <FormattedMessage id="looks.intro" />
        </p>
        <p style={{ margin: 0, fontSize: 13 }}>
          <FormattedMessage id="looks.free" />
        </p>
      </div>

      {soberLocked && (
        <div className="primo-banner" role="note" data-testid="look-sober-notice">
          <FormattedMessage id="looks.soberLocked" />
        </div>
      )}
      {starterLocked && (
        <div className="primo-banner primo-banner--warn" role="note" data-testid="look-starter-notice">
          <FormattedMessage id="looks.starterLocked" />
        </div>
      )}
      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Color schemes (W20 contract: scheme-${key}) */}
      {!soberLocked && (
        <div className="primo-stack" style={{ gap: 8 }}>
          <strong>
            <FormattedMessage id="looks.schemesTitle" />
          </strong>
          <div className="primo-row" style={{ gap: 8 }}>
            {COLOR_SCHEMES.map((s) => (
              <button
                key={s.key}
                type="button"
                className="primo-btn primo-btn-secondary"
                data-testid={`scheme-${s.key}`}
                aria-pressed={scheme === s.key}
                disabled={saving}
                onClick={() => void handleSelectScheme(s.key)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: s.background,
                    border: '1.5px solid #10142a',
                    display: 'inline-block',
                  }}
                />
                {s.name_nl}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Two-column layout on tablet+: Demo Look Cards + Controls on left, Live Preview on right */}
      <div className="primo-grid-2">
        <div className="primo-stack">
          {/* Grouped Demo Look Gallery matching public/demo/index.html T_theme() */}
          {DEMO_LOOK_GROUPS.map((grp) => {
            const items = ALL_LOOKS.filter((l) => l.group === grp.key);
            if (items.length === 0) return null;
            return (
              <div key={grp.key} className="primo-stack" style={{ gap: 8 }}>
                <h2 className="primo-group-heading">
                  <FormattedMessage id={grp.labelId} />
                </h2>
                <div className="primo-thg">
                  {items.map((look: NormalizedLook) => {
                    const allowed = isLookAllowedForVenue(look.slug, policy);
                    const isSelected = selectedSlug === look.slug;
                    const isCartoonCard = look.slug === 'cartoon';
                    return (
                      <button
                        key={look.slug}
                        type="button"
                        className={`primo-thc${isSelected ? ' primo-thc--selected' : ''}`}
                        data-testid={`look-card-${look.slug}`}
                        data-th={look.slug}
                        aria-pressed={isSelected}
                        disabled={!allowed}
                        onClick={() => handleSelectLook(look.slug)}
                        style={{
                          background: look.tokens.bg,
                          color: look.tokens.text,
                        }}
                      >
                        <span
                          className="primo-thc-name"
                          style={{
                            fontFamily: isCartoonCard
                              ? "'Lilita One', sans-serif"
                              : look.tokens.fontHeading,
                            fontWeight: isCartoonCard ? 400 : look.tokens.headingWeight,
                            fontStyle: look.tokens.headingStyle,
                            textTransform: isCartoonCard
                              ? 'none'
                              : (look.tokens.headingCase as 'none' | 'uppercase'),
                            letterSpacing: look.tokens.letterSpacing,
                          }}
                        >
                          {look.name}
                        </span>
                        <i
                          className="primo-thc-bar"
                          aria-hidden="true"
                          style={{
                            background: isCartoonCard ? '#10142a' : look.tokens.accent,
                          }}
                        />
                        <small
                          className="primo-thc-desc"
                          style={{
                            fontFamily: look.tokens.fontBody,
                            color: isCartoonCard ? '#10142a' : look.tokens.muted,
                          }}
                        >
                          <FormattedMessage id={look.descriptionKey} />
                        </small>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Legacy standard Looks (auto-open for sober/starter venues or venues currently using one) */}
          <details
            className="primo-legacy-looks"
            open={soberLocked || starterLocked || isStandardLegacyLook}
            data-testid="look-legacy-group"
          >
            <summary>
              <FormattedMessage id="looks.legacyGroupTitle" />
            </summary>
            <div className="primo-look-gallery">
              {STANDARD_LOOKS.map((look) => {
                const allowed = isLookAllowedForVenue(look.slug, policy);
                const isSelected = selectedSlug === look.slug;
                return (
                  <button
                    key={look.slug}
                    type="button"
                    className={`primo-look-mini${isSelected ? ' primo-look-mini--selected' : ''}`}
                    data-testid={`look-card-${look.slug}`}
                    aria-pressed={isSelected}
                    disabled={!allowed}
                    onClick={() => handleSelectLook(look.slug)}
                    style={{
                      background: look.tokens.bg,
                      color: look.tokens.text,
                      borderColor: isSelected ? look.tokens.accent : look.tokens.line,
                    }}
                  >
                    <span
                      className="primo-look-mini-bar"
                      aria-hidden="true"
                      style={{ background: look.tokens.coverBg }}
                    />
                    <span
                      className="primo-look-mini-name"
                      style={{ fontFamily: look.tokens.fontHeading }}
                    >
                      {look.name}
                    </span>
                    <span className="primo-look-mini-meta" style={{ color: look.tokens.muted }}>
                      <FormattedMessage id={look.descriptionKey} />
                    </span>
                  </button>
                );
              })}
            </div>
          </details>

          {/* Accent Picker (4 options + custom hex with WCAG 4.5:1 check) for legacy standard Looks */}
          {isStandardLegacyLook && (
            <div className="primo-stack" style={{ gap: 8 }}>
              <strong>
                <FormattedMessage id="looks.accent" />
              </strong>
              <div className="primo-row" style={{ gap: 8 }}>
                {activeLook.accentOptions.map((hex) => {
                  const isPicked = normalizedAccent === hex.toUpperCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      data-testid={`look-accent-${hex.toLowerCase()}`}
                      aria-pressed={isPicked}
                      aria-label={hex}
                      onClick={() => setAccentInput(hex)}
                      style={{
                        minWidth: 44,
                        padding: '6px 12px',
                        borderColor: isPicked ? '#10142a' : undefined,
                      }}
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          background: hex,
                          border: '1.5px solid #10142a',
                          display: 'inline-block',
                        }}
                      />
                    </button>
                  );
                })}
              </div>

              <div className="primo-row" style={{ gap: 8, alignItems: 'center' }}>
                <label className="primo-field" style={{ flex: 1 }}>
                  <FormattedMessage id="looks.customColor" />
                  <input
                    type="text"
                    className="primo-input"
                    data-testid="look-accent-custom"
                    value={accentInput}
                    onChange={(ev) => setAccentInput(ev.target.value)}
                    placeholder="#E07A5F"
                  />
                </label>
                <input
                  type="color"
                  aria-label={intl.formatMessage({ id: 'looks.customColor' })}
                  value={normalizedAccent ?? activeLook.accentDefault}
                  onChange={(ev) => setAccentInput(ev.target.value.toUpperCase())}
                  style={{ width: 48, height: 46, padding: 2, marginTop: 22, cursor: 'pointer' }}
                />
              </div>

              <div data-testid="look-contrast-status" style={{ fontSize: 13 }}>
                {!accentValid ? (
                  <span style={{ color: '#7f1d1d', fontWeight: 600 }}>
                    <FormattedMessage id="looks.contrastTooLow" />
                  </span>
                ) : (
                  <span>
                    <FormattedMessage
                      id="looks.contrastOk"
                      values={{ ratio: onAccentInfo.ratio }}
                    />
                  </span>
                )}
              </div>

              {accentValid && accentTextCheck?.usesFallback && (
                <div className="primo-banner" role="note" style={{ fontSize: 13 }}>
                  <FormattedMessage id="looks.accentTextFallback" />
                </div>
              )}
            </div>
          )}

          {/* Speels (Cartoon) sector motifs toggle (P07c #6: Cartoon only) */}
          {selectedSlug === 'cartoon' && (
            <div className="primo-stack" style={{ gap: 6 }}>
              <strong>
                <FormattedMessage id="looks.motifs" />
              </strong>
              <div className="primo-row">
                <button
                  type="button"
                  className={`primo-chip${motifs ? ' primo-chip--active' : ''}`}
                  data-testid="look-motifs-on"
                  aria-pressed={motifs}
                  onClick={() => setMotifs(true)}
                >
                  <FormattedMessage id="looks.motifsOn" />
                </button>
                <button
                  type="button"
                  className={`primo-chip${!motifs ? ' primo-chip--active' : ''}`}
                  data-testid="look-motifs-off"
                  aria-pressed={!motifs}
                  onClick={() => setMotifs(false)}
                >
                  <FormattedMessage id="looks.motifsOff" />
                </button>
              </div>
              <span style={{ fontSize: 12 }}>
                <FormattedMessage id="looks.motifsHelp" />
              </span>
            </div>
          )}

          {/* Premium & Rust settings (§14.1b, §14.1c, P07c #7 matglas experiment) */}
          {activeLook.noCartoon && (
            <div className="primo-stack" style={{ gap: 10 }}>
              <div className="primo-stack" style={{ gap: 6 }}>
                <strong>
                  <FormattedMessage id="looks.background" />
                </strong>
                <div className="primo-row">
                  <button
                    type="button"
                    className={`primo-chip${background === 'foto' ? ' primo-chip--active' : ''}`}
                    data-testid="look-bg-foto"
                    aria-pressed={background === 'foto'}
                    onClick={() => setBackground('foto')}
                  >
                    <FormattedMessage id="looks.bgBlurred" />
                  </button>
                  <button
                    type="button"
                    className={`primo-chip${background === 'off' ? ' primo-chip--active' : ''}`}
                    data-testid="look-bg-off"
                    aria-pressed={background === 'off'}
                    onClick={() => setBackground('off')}
                  >
                    <FormattedMessage id="looks.bgSolid" />
                  </button>
                </div>
                <span style={{ fontSize: 12 }}>
                  <FormattedMessage id="looks.bgHelp" />
                </span>

                {background === 'foto' && (
                  <div className="primo-stack" style={{ gap: 10, marginTop: 6 }}>
                    <div className="primo-stack" style={{ gap: 6 }}>
                      <strong style={{ fontSize: 13 }}>
                        <FormattedMessage id="looks.bgClarityLabel" />
                      </strong>
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        {(['sfeer', 'herkenbaar', 'duidelijk'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={`primo-chip${bgMode === m ? ' primo-chip--active' : ''}`}
                            data-testid={`look-bg-mode-${m}`}
                            aria-pressed={bgMode === m}
                            onClick={() => setBgMode(m)}
                          >
                            <FormattedMessage
                              id={
                                m === 'sfeer'
                                  ? 'looks.bgModeSfeer'
                                  : m === 'herkenbaar'
                                    ? 'looks.bgModeHerkenbaar'
                                    : 'looks.bgModeDuidelijk'
                              }
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Optional separate background photo (max 1280px WebP, Geen / Cartoon only) */}
                    <div className="primo-stack" style={{ gap: 6 }}>
                      <strong style={{ fontSize: 13 }}>
                        <FormattedMessage id="looks.bgPhotoTitle" />
                      </strong>
                      <span style={{ fontSize: 12, color: 'var(--p-muted)' }}>
                        <FormattedMessage id="looks.bgPhotoHint" />
                      </span>
                      <PhotoFilterUploader
                        mode="media"
                        allowPopArt={false}
                        maxDimensionOverride={BACKGROUND_PHOTO_MAX_PX}
                        choice={bgFilterChoice === 'cartoon' ? 'cartoon' : 'plain'}
                        onChoiceChange={(next) =>
                          setBgFilterChoice(next === 'cartoon' ? 'cartoon' : 'plain')
                        }
                        candidates={bgCandidates}
                        onCandidatesChange={(next) => {
                          setBgCandidates(next);
                          setShowBgOwnError(false);
                          if (next) {
                            setClearBgImage(false);
                            setBgFocalX(0.5);
                            setBgFocalY(0.5);
                          }
                        }}
                        ownPhotoConfirmed={bgOwnConfirmed}
                        onOwnPhotoConfirmedChange={(ok) => {
                          setBgOwnConfirmed(ok);
                          if (ok) setShowBgOwnError(false);
                        }}
                        existingImageUrl={clearBgImage ? null : bgImageUrl}
                        onClearExisting={() => {
                          setBgCandidates(null);
                          setBgImageUrl(null);
                          setClearBgImage(true);
                        }}
                        disabled={saving}
                        inputTestId="look-bg-photo-input"
                        showOwnPhotoError={showBgOwnError}
                      />

                      {((bgImageUrl && !clearBgImage) || bgCandidates) && (
                        <>
                          <FocalPointPicker
                            imageUrl={
                              bgCandidates
                                ? bgCandidates.getDataUrlForChoice(
                                    bgFilterChoice === 'cartoon' ? 'cartoon' : 'plain',
                                  )
                                : bgImageUrl!
                            }
                            focalX={bgFocalX}
                            focalY={bgFocalY}
                            onChange={(x, y) => {
                              setBgFocalX(x);
                              setBgFocalY(y);
                            }}
                            labelId="looks.coverFocalHint"
                            aspectRatio="16 / 9"
                            testId="look-bg-photo-focal-picker"
                          />
                          <div>
                            <button
                              type="button"
                              className="primo-btn primo-btn-secondary"
                              style={{ minHeight: 36, fontSize: 13 }}
                              data-testid="look-bg-photo-use-cover"
                              onClick={() => {
                                setBgCandidates(null);
                                setBgImageUrl(null);
                                setClearBgImage(true);
                              }}
                            >
                              <FormattedMessage id="looks.bgPhotoUseCover" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="primo-stack" style={{ gap: 6 }}>
                <strong>
                  <FormattedMessage id="looks.edges" />
                </strong>
                <div className="primo-row">
                  <button
                    type="button"
                    className={`primo-chip${edges === 'spin' ? ' primo-chip--active' : ''}`}
                    data-testid="look-edge-spin"
                    aria-pressed={edges === 'spin'}
                    onClick={() => setEdges('spin')}
                  >
                    <FormattedMessage id="looks.edgeSpin" />
                  </button>
                  <button
                    type="button"
                    className={`primo-chip${edges === 'pulse' ? ' primo-chip--active' : ''}`}
                    data-testid="look-edge-pulse"
                    aria-pressed={edges === 'pulse'}
                    onClick={() => setEdges('pulse')}
                  >
                    <FormattedMessage id="looks.edgePulse" />
                  </button>
                  <button
                    type="button"
                    className={`primo-chip${edges === 'off' ? ' primo-chip--active' : ''}`}
                    data-testid="look-edge-off"
                    aria-pressed={edges === 'off'}
                    onClick={() => setEdges('off')}
                  >
                    <FormattedMessage id="looks.bgOff" />
                  </button>
                </div>
              </div>

              <div className="primo-stack" style={{ gap: 6 }}>
                <strong>
                  <FormattedMessage id="looks.glare" />
                </strong>
                <div className="primo-row">
                  <button
                    type="button"
                    className={`primo-chip${glare === 'random' ? ' primo-chip--active' : ''}`}
                    data-testid="look-glare-random"
                    aria-pressed={glare === 'random'}
                    onClick={() => setGlare('random')}
                  >
                    <FormattedMessage id="looks.glareRandom" />
                  </button>
                  <button
                    type="button"
                    className={`primo-chip${glare === 'calm' ? ' primo-chip--active' : ''}`}
                    data-testid="look-glare-calm"
                    aria-pressed={glare === 'calm'}
                    onClick={() => setGlare('calm')}
                  >
                    <FormattedMessage id="looks.glareCalm" />
                  </button>
                  <button
                    type="button"
                    className={`primo-chip${glare === 'off' ? ' primo-chip--active' : ''}`}
                    data-testid="look-glare-off"
                    aria-pressed={glare === 'off'}
                    onClick={() => setGlare('off')}
                  >
                    <FormattedMessage id="looks.glareOff" />
                  </button>
                </div>
                <span style={{ fontSize: 12 }}>
                  <FormattedMessage id="looks.glareHelp" />
                </span>
              </div>
            </div>
          )}

          {/* Cover Upload + Focal Point Crop (§14.4, §11.3) */}
          <div className="primo-stack" style={{ gap: 8 }}>
            <strong>
              <FormattedMessage id="looks.uploadCover" />
            </strong>
            <div className="primo-row" style={{ gap: 8 }}>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                data-testid="look-cover-input"
                disabled={uploading}
                onChange={(ev) => void handleCoverUpload(ev)}
              />
              {coverUrl && !clearCover && (
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="look-cover-keep-motif"
                  onClick={() => {
                    setCoverUrl(null);
                    setClearCover(true);
                  }}
                >
                  <FormattedMessage id="looks.keepMotif" />
                </button>
              )}
            </div>

            {coverUrl && !clearCover && (
              <FocalPointPicker
                imageUrl={coverUrl}
                focalX={focalX}
                focalY={focalY}
                onChange={(x, y) => {
                  setFocalX(x);
                  setFocalY(y);
                }}
                labelId="looks.coverFocalHint"
                aspectRatio="16 / 9"
                testId="look-cover-focal-picker"
              />
            )}
          </div>

          {/* Draft & Publish buttons (§14.4, sticky on mobile 320/390px) */}
          <div className="primo-sticky-submit primo-row" style={{ gap: 10 }}>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              data-testid="look-save-draft"
              disabled={saving || !accentValid}
              onClick={() => void persistLook('draft')}
              style={{ flex: 1 }}
            >
              <FormattedMessage id="looks.saveDraft" />
            </button>
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              data-testid="look-publish"
              disabled={saving || !accentValid}
              onClick={() => void persistLook('publish')}
              style={{ flex: 1 }}
            >
              <FormattedMessage id="looks.publish" />
            </button>
          </div>
        </div>

        {/* Live Preview with the venue's OWN content (§14.4) */}
        <div className="primo-stack" style={{ gap: 8 }}>
          <strong>
            <FormattedMessage id="looks.preview" /> · {activeLook.name}
          </strong>
          <div className="primo-phone-frame" data-testid="studio-look-live-preview">
            <LookProvider
              lookSlug={selectedSlug}
              accentColor={isStandardLegacyLook ? normalizedAccent : null}
              scheme={scheme}
              coverUrl={clearCover ? null : coverUrl}
              coverFocalX={focalX}
              coverFocalY={focalY}
              bgImageUrl={
                bgCandidates
                  ? bgCandidates.getDataUrlForChoice(
                      bgFilterChoice === 'cartoon' ? 'cartoon' : 'plain',
                    )
                  : clearBgImage
                    ? null
                    : bgImageUrl
              }
              bgFocalX={bgFocalX}
              bgFocalY={bgFocalY}
              bgMode={bgMode}
              glare={glare}
              background={background}
              edges={edges}
              motifsEnabled={motifs}
              categorySlug={categorySlug}
              businessType={venue.business_type}
              policy={policy}
              embedded
              testId="studio-look-preview-root"
            >
              <LookHubRenderer
                venueName={venue.name}
                categoryLabel={activeLook.name}
                tagline={venue.tagline ?? ''}
                coverUrl={clearCover ? null : coverUrl}
                focalX={focalX}
                focalY={focalY}
                hideHeader
                primaryCtaLabel={intl.formatMessage({ id: ctas.primaryKey })}
                secondaryCtaLabel={intl.formatMessage({ id: ctas.secondaryKey })}
                listTitle={
                  previewRows.length > 0
                    ? intl.formatMessage({
                        id: isHoreca ? 'horeca.menuTitle' : 'studio.services',
                      })
                    : undefined
                }
                listRows={previewRows}
              />
            </LookProvider>
          </div>
        </div>
      </div>
    </section>
  );
}
