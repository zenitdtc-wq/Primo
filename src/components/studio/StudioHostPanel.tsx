import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  clearPhotoFilterSession,
  DEFAULT_POPART_CHOICE,
  DEFAULT_POPART_STYLE,
  getPhotoFilterSession,
  isPopArtChoice,
  parsePopArtChoice,
  setPhotoFilterSession,
  type PhotoFilterChoice,
} from '@/lib/photoFilterSession';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import {
  DEFAULT_HOST_AVATAR_CONFIG,
  EMPTY_HOST_PROFILE,
  HOST_BEARD_STYLES,
  HOST_COLLAR_STYLES,
  HOST_EARRINGS_STYLES,
  HOST_EYEBROW_STYLES,
  HOST_GLASSES_STYLES,
  HOST_HAIR_COLORS,
  HOST_HAIR_STYLES,
  HOST_MOODS,
  HOST_MUSTACHE_STYLES,
  HOST_SHIRT_COLORS,
  HOST_SKIN_TONES,
  normalizeAvatarConfig,
  type HostAvatarConfig,
  type HostAvatarMode,
  type HostAvatarMood,
  type VenueHostProfile,
} from '@/lib/hostProfile';
import { HostCard } from '@/components/hub/HostCard';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { useLook } from '@/components/looks/LookProvider';

export interface StudioHostPanelProps {
  venueId: string;
  venueName: string;
  host: VenueHostProfile | null;
  isOwner: boolean;
  onSaved: () => Promise<void> | void;
}

export function StudioHostPanel({
  venueId,
  venueName,
  host,
  isOwner,
  onSaved,
}: StudioHostPanelProps) {
  const intl = useIntl();
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';
  const base = host ?? EMPTY_HOST_PROFILE;
  const sessionKey = `host:${venueId}`;
  const initialSession = useMemo(() => getPhotoFilterSession(sessionKey), [sessionKey]);

  const [name, setName] = useState(base.name);
  const [role, setRole] = useState(base.role);
  const [since, setSince] = useState(base.since);
  const [hello, setHello] = useState(base.hello);
  const [pick, setPick] = useState(base.pick);
  const [pickWhy, setPickWhy] = useState(base.pick_why);
  const [why, setWhy] = useState(base.why);
  const [note, setNote] = useState(base.note);
  const [facts, setFacts] = useState<[string, string, string]>([
    base.facts[0] ?? '',
    base.facts[1] ?? '',
    base.facts[2] ?? '',
  ]);
  const [avatarMode, setAvatarMode] = useState<HostAvatarMode>(() => {
    if (initialSession?.candidates) {
      if (isPopArtChoice(initialSession.choice)) return 'photo_popart';
      if (initialSession.choice === 'cartoon') return 'photo_cartoon';
      return 'photo_plain';
    }
    return base.avatar_mode;
  });
  const [avatarConfig, setAvatarConfig] = useState<HostAvatarConfig>(() =>
    normalizeAvatarConfig(base.avatar_config),
  );
  const [savedAvatarUrl, setSavedAvatarUrl] = useState<string | null>(base.avatar_url);
  const [savedPopArtGridUrl, setSavedPopArtGridUrl] = useState<string | null>(
    base.avatar_popart_grid_url ?? null,
  );
  const [showPopArtGrid, setShowPopArtGrid] = useState<boolean>(() =>
    initialSession?.candidates && initialSession.showPopArtGrid !== undefined
      ? initialSession.showPopArtGrid
      : Boolean(base.show_popart_grid),
  );
  const [previewMood, setPreviewMood] = useState<HostAvatarMood>(
    base.avatar_config.defaultMood || 'happy',
  );
  const [candidates, setCandidates] = useState<FilteredPhotoCandidateSet | null>(
    () => initialSession?.candidates ?? null,
  );
  const [filterChoice, setFilterChoice] = useState<PhotoFilterChoice>(() => {
    if (initialSession) return initialSession.choice;
    return base.avatar_mode === 'photo_popart'
      ? DEFAULT_POPART_CHOICE
      : base.avatar_mode === 'photo_plain'
        ? 'plain'
        : 'cartoon';
  });
  const [bubbleText, setBubbleText] = useState<string>(
    () => initialSession?.bubbleText ?? intl.formatMessage({ id: 'photo.popartBubbleDefault' }),
  );
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState<boolean>(
    () => initialSession?.ownPhotoConfirmed ?? false,
  );
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (candidates) {
      setPhotoFilterSession(sessionKey, {
        candidates,
        choice: filterChoice,
        bubbleText,
        ownPhotoConfirmed,
        showPopArtGrid,
      });
    }
  }, [sessionKey, candidates, filterChoice, bubbleText, ownPhotoConfirmed, showPopArtGrid]);

  useEffect(() => {
    const next = host ?? EMPTY_HOST_PROFILE;
    setName(next.name);
    setRole(next.role);
    setSince(next.since);
    setHello(next.hello);
    setPick(next.pick);
    setPickWhy(next.pick_why);
    setWhy(next.why);
    setNote(next.note);
    setFacts([next.facts[0] ?? '', next.facts[1] ?? '', next.facts[2] ?? '']);
    const normCfg = normalizeAvatarConfig(next.avatar_config);
    setAvatarConfig(normCfg);
    setPreviewMood(normCfg.defaultMood);
    setSavedAvatarUrl(next.avatar_url);
    setSavedPopArtGridUrl(next.avatar_popart_grid_url ?? null);

    // Keep active in-session source photo + chosen Pop Art style/variant/bubble intact across saves
    const activeSession = getPhotoFilterSession(sessionKey);
    if (!activeSession?.candidates) {
      setAvatarMode(next.avatar_mode);
      setFilterChoice(
        next.avatar_mode === 'photo_popart'
          ? DEFAULT_POPART_CHOICE
          : next.avatar_mode === 'photo_plain'
            ? 'plain'
            : 'cartoon',
      );
      setShowPopArtGrid(Boolean(next.show_popart_grid));
    }
  }, [host, sessionKey]);

  const activePreviewUrl = useMemo(() => {
    if (avatarMode === 'svg') return null;
    if (candidates) {
      return candidates.getDataUrlForChoice(filterChoice, bubbleText);
    }
    return savedAvatarUrl;
  }, [avatarMode, candidates, filterChoice, bubbleText, savedAvatarUrl]);

  const draftProfile: VenueHostProfile = useMemo(
    () => ({
      name: name.trim(),
      role: role.trim(),
      since: since.trim(),
      hello: hello.trim(),
      pick: pick.trim(),
      pick_why: pickWhy.trim(),
      why: why.trim(),
      note: note.trim(),
      facts: facts.map((f) => f.trim()).filter(Boolean),
      avatar_mode: avatarMode,
      avatar_config: avatarConfig,
      avatar_url: activePreviewUrl,
      avatar_popart_grid_url:
        avatarMode === 'photo_popart' && showPopArtGrid ? savedPopArtGridUrl : null,
      show_popart_grid: avatarMode === 'photo_popart' && showPopArtGrid,
      published: true,
    }),
    [
      name,
      role,
      since,
      hello,
      pick,
      pickWhy,
      why,
      note,
      facts,
      avatarMode,
      avatarConfig,
      activePreviewUrl,
      showPopArtGrid,
      savedPopArtGridUrl,
    ],
  );

  const patchConfig = <K extends keyof HostAvatarConfig>(key: K, val: HostAvatarConfig[K]) => {
    setAvatarConfig((prev) => ({ ...prev, [key]: val }));
    if (key === 'defaultMood') {
      setPreviewMood(val as HostAvatarMood);
    }
    setFeedback(null);
  };

  const handleFilterChoiceChange = (nextChoice: PhotoFilterChoice) => {
    setFilterChoice(nextChoice);
    if (isPopArtChoice(nextChoice)) {
      setAvatarMode('photo_popart');
    } else if (nextChoice === 'cartoon') {
      setAvatarMode('photo_cartoon');
    } else {
      setAvatarMode('photo_plain');
    }
    setFeedback(null);
  };

  const handleAvatarModeClick = (nextMode: HostAvatarMode) => {
    setAvatarMode(nextMode);
    if (nextMode === 'photo_popart' && !isPopArtChoice(filterChoice)) {
      const remembered = getPhotoFilterSession(sessionKey)?.choice;
      setFilterChoice(
        remembered && isPopArtChoice(remembered) ? remembered : DEFAULT_POPART_CHOICE,
      );
    } else if (nextMode === 'photo_cartoon') {
      setFilterChoice('cartoon');
    } else if (nextMode === 'photo_plain') {
      setFilterChoice('plain');
    }
    setFeedback(null);
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!isOwner) return;

    if (avatarMode !== 'svg' && candidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setError(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSaving(true);
    setError(null);
    setShowOwnPhotoError(false);
    setFeedback(null);

    try {
      let finalAvatarUrl: string | null = avatarMode === 'svg' ? null : savedAvatarUrl;
      let finalGridUrl: string | null =
        avatarMode === 'photo_popart' && showPopArtGrid ? savedPopArtGridUrl : null;

      if (avatarMode !== 'svg' && candidates) {
        const chosenBlob = await candidates.getBlobForChoice(filterChoice, bubbleText);
        finalAvatarUrl = await uploadProcessedVenuePhoto(
          supabase,
          venueId,
          'host-avatar',
          chosenBlob,
        );
        if (avatarMode === 'photo_popart' && showPopArtGrid) {
          const parsed = parsePopArtChoice(filterChoice);
          const gridBlob = await candidates.buildPopArtGridBlob(
            parsed?.style ?? DEFAULT_POPART_STYLE,
            parsed?.variantIndex ?? 0,
            bubbleText,
          );
          finalGridUrl = await uploadProcessedVenuePhoto(
            supabase,
            venueId,
            'host-popart-grid',
            gridBlob,
          );
        } else {
          finalGridUrl = null;
        }
        setSavedAvatarUrl(finalAvatarUrl);
        setSavedPopArtGridUrl(finalGridUrl);
      }

      const cleanFacts = facts.map((f) => f.trim()).filter(Boolean).slice(0, 3);
      const { error: rpcErr } = await supabase.rpc('save_venue_host', {
        p_venue_id: venueId,
        p_name: name.trim(),
        p_role: role.trim(),
        p_since: since.trim(),
        p_hello: hello.trim(),
        p_pick: pick.trim(),
        p_pick_why: pickWhy.trim(),
        p_why: why.trim(),
        p_note: note.trim(),
        p_facts: cleanFacts,
        p_avatar_mode: avatarMode,
        p_avatar_config: avatarConfig,
        p_avatar_url: finalAvatarUrl,
        p_published: true,
        p_avatar_popart_grid_url: finalGridUrl,
        p_show_popart_grid: avatarMode === 'photo_popart' && showPopArtGrid && Boolean(finalGridUrl),
      });

      if (rpcErr) {
        setError(intl.formatMessage({ id: 'errors.generic' }));
        setSaving(false);
        return;
      }

      setFeedback(
        intl.formatMessage(
          { id: 'host.savedToast' },
          { name: name.trim() || venueName },
        ),
      );
      await onSaved();
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      className="primo-card primo-card--calm primo-card--ribboned primo-stack primo-host-studio"
      data-testid="studio-host-panel"
    >
      <div className="primo-studio-form-rib" aria-hidden="true">
        <DemoShardsSvg
          fill="var(--p-ribbon-host, #e8336d)"
          width={300}
          height={26}
          variant={isCartoon ? 'cartoon' : 'refined'}
        />
      </div>
      <div className="primo-stack" style={{ gap: 4 }}>
        <h1 className="primo-heading" style={{ margin: 0 }}>
          <FormattedMessage id="host.studioTitle" />
        </h1>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
          <FormattedMessage id="host.studioIntro" />
        </p>
      </div>

      {!isOwner && (
        <div className="primo-banner" role="note" data-testid="studio-host-owner-only">
          <FormattedMessage id="host.ownerOnly" />
        </div>
      )}

      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status" data-testid="host-save-feedback">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Live Preview (matches public/demo/index.html .hprev) */}
      <div className="primo-hprev" data-testid="host-live-preview">
        <div className="primo-hprev-top">
          <span className="primo-hprev-label">
            <FormattedMessage id="host.livePreview" />
          </span>
          {avatarMode === 'svg' && (
            <div className="primo-row" style={{ gap: 4, flexWrap: 'wrap' }}>
              {HOST_MOODS.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`primo-chip${previewMood === m ? ' primo-chip--active' : ''}`}
                  data-testid={`host-mood-${m}`}
                  aria-pressed={previewMood === m}
                  disabled={!isOwner}
                  onClick={() => patchConfig('defaultMood', m)}
                >
                  <FormattedMessage id={`host.mood.${m}`} />
                </button>
              ))}
            </div>
          )}
        </div>
        <HostCard
          host={draftProfile}
          venueName={venueName}
          moodOverride={previewMood}
          forcePreview
        />
      </div>

      <form onSubmit={(ev) => void handleSubmit(ev)} className="primo-stack" style={{ gap: 14 }}>
        {/* Avatar choice: 4 modes (SVG builder remains default) */}
        <fieldset className="primo-host-fieldset" disabled={!isOwner}>
          <legend className="primo-host-legend">
            <FormattedMessage id="host.avatarHeading" />
          </legend>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`primo-chip${avatarMode === 'svg' ? ' primo-chip--active' : ''}`}
              data-testid="host-avatar-mode-svg"
              aria-pressed={avatarMode === 'svg'}
              onClick={() => handleAvatarModeClick('svg')}
            >
              <FormattedMessage id="host.avatarMode.svg" />
            </button>
            <button
              type="button"
              className={`primo-chip${avatarMode === 'photo_popart' ? ' primo-chip--active' : ''}`}
              data-testid="host-avatar-mode-photo-popart"
              aria-pressed={avatarMode === 'photo_popart'}
              onClick={() => handleAvatarModeClick('photo_popart')}
            >
              <FormattedMessage id="host.avatarMode.photoPopart" />
            </button>
            <button
              type="button"
              className={`primo-chip${avatarMode === 'photo_cartoon' ? ' primo-chip--active' : ''}`}
              data-testid="host-avatar-mode-photo-cartoon"
              aria-pressed={avatarMode === 'photo_cartoon'}
              onClick={() => handleAvatarModeClick('photo_cartoon')}
            >
              <FormattedMessage id="host.avatarMode.photoCartoon" />
            </button>
            <button
              type="button"
              className={`primo-chip${avatarMode === 'photo_plain' ? ' primo-chip--active' : ''}`}
              data-testid="host-avatar-mode-photo-plain"
              aria-pressed={avatarMode === 'photo_plain'}
              onClick={() => handleAvatarModeClick('photo_plain')}
            >
              <FormattedMessage id="host.avatarMode.photoPlain" />
            </button>
          </div>

          {avatarMode === 'svg' ? (
            <div className="primo-avatar-builder" data-testid="host-avatar-builder">
              {/* Skin tone */}
              <div className="primo-avatar-group">
                <span className="primo-avatar-group-lbl">
                  <FormattedMessage id="host.builder.skin" />
                </span>
                <div className="primo-swatch-row">
                  {HOST_SKIN_TONES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`primo-swatch${avatarConfig.skin === hex ? ' primo-swatch--active' : ''}`}
                      aria-label={hex}
                      aria-pressed={avatarConfig.skin === hex}
                      style={{ background: hex }}
                      onClick={() => patchConfig('skin', hex)}
                    />
                  ))}
                </div>
              </div>

              {/* Hair style */}
              <div className="primo-avatar-group">
                <span className="primo-avatar-group-lbl">
                  <FormattedMessage id="host.builder.hairStyle" />
                </span>
                <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {HOST_HAIR_STYLES.map((hs) => (
                    <button
                      key={hs}
                      type="button"
                      className={`primo-chip${avatarConfig.hairStyle === hs ? ' primo-chip--active' : ''}`}
                      data-testid={`host-hair-${hs}`}
                      aria-pressed={avatarConfig.hairStyle === hs}
                      onClick={() => patchConfig('hairStyle', hs)}
                    >
                      <FormattedMessage id={`host.hair.${hs}`} />
                    </button>
                  ))}
                </div>
              </div>

              {/* Hair color + grey streaks */}
              {avatarConfig.hairStyle !== 'bald' && (
                <div className="primo-avatar-group">
                  <span className="primo-avatar-group-lbl">
                    <FormattedMessage id="host.builder.hairColor" />
                  </span>
                  <div className="primo-swatch-row">
                    {HOST_HAIR_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`primo-swatch${avatarConfig.hairColor === hex ? ' primo-swatch--active' : ''}`}
                        aria-label={hex}
                        aria-pressed={avatarConfig.hairColor === hex}
                        style={{ background: hex }}
                        onClick={() => patchConfig('hairColor', hex)}
                      />
                    ))}
                  </div>
                  <label className="primo-checkbox-row" style={{ marginTop: 4 }}>
                    <input
                      type="checkbox"
                      checked={avatarConfig.greyStreaks}
                      data-testid="host-hair-grey-streaks"
                      onChange={(ev) => patchConfig('greyStreaks', ev.target.checked)}
                    />
                    <span>
                      <FormattedMessage id="host.builder.greyStreaks" />
                    </span>
                  </label>
                </div>
              )}

              {/* Eyebrows */}
              <div className="primo-avatar-group">
                <span className="primo-avatar-group-lbl">
                  <FormattedMessage id="host.builder.eyebrows" />
                </span>
                <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {HOST_EYEBROW_STYLES.map((eb) => (
                    <button
                      key={eb}
                      type="button"
                      className={`primo-chip${avatarConfig.eyebrows === eb ? ' primo-chip--active' : ''}`}
                      aria-pressed={avatarConfig.eyebrows === eb}
                      onClick={() => patchConfig('eyebrows', eb)}
                    >
                      <FormattedMessage id={`host.eyebrows.${eb}`} />
                    </button>
                  ))}
                </div>
              </div>

              {/* Beard & Mustache */}
              <div className="primo-avatar-grid-2">
                <div className="primo-avatar-group">
                  <span className="primo-avatar-group-lbl">
                    <FormattedMessage id="host.builder.beard" />
                  </span>
                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {HOST_BEARD_STYLES.map((bd) => (
                      <button
                        key={bd}
                        type="button"
                        className={`primo-chip${avatarConfig.beard === bd ? ' primo-chip--active' : ''}`}
                        aria-pressed={avatarConfig.beard === bd}
                        onClick={() => patchConfig('beard', bd)}
                      >
                        <FormattedMessage id={`host.beard.${bd}`} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="primo-avatar-group">
                  <span className="primo-avatar-group-lbl">
                    <FormattedMessage id="host.builder.mustache" />
                  </span>
                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {HOST_MUSTACHE_STYLES.map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        className={`primo-chip${avatarConfig.mustache === ms ? ' primo-chip--active' : ''}`}
                        aria-pressed={avatarConfig.mustache === ms}
                        onClick={() => patchConfig('mustache', ms)}
                      >
                        <FormattedMessage id={`host.mustache.${ms}`} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Glasses & Earrings */}
              <div className="primo-avatar-grid-2">
                <div className="primo-avatar-group">
                  <span className="primo-avatar-group-lbl">
                    <FormattedMessage id="host.builder.glasses" />
                  </span>
                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {HOST_GLASSES_STYLES.map((gl) => (
                      <button
                        key={gl}
                        type="button"
                        className={`primo-chip${avatarConfig.glasses === gl ? ' primo-chip--active' : ''}`}
                        aria-pressed={avatarConfig.glasses === gl}
                        onClick={() => patchConfig('glasses', gl)}
                      >
                        <FormattedMessage id={`host.glasses.${gl}`} />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="primo-avatar-group">
                  <span className="primo-avatar-group-lbl">
                    <FormattedMessage id="host.builder.earrings" />
                  </span>
                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {HOST_EARRINGS_STYLES.map((er) => (
                      <button
                        key={er}
                        type="button"
                        className={`primo-chip${avatarConfig.earrings === er ? ' primo-chip--active' : ''}`}
                        aria-pressed={avatarConfig.earrings === er}
                        onClick={() => patchConfig('earrings', er)}
                      >
                        <FormattedMessage id={`host.earrings.${er}`} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Shirt color + collar */}
              <div className="primo-avatar-group">
                <span className="primo-avatar-group-lbl">
                  <FormattedMessage id="host.builder.shirtColor" />
                </span>
                <div className="primo-swatch-row">
                  {HOST_SHIRT_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`primo-swatch${avatarConfig.shirtColor === hex ? ' primo-swatch--active' : ''}`}
                      aria-label={hex}
                      aria-pressed={avatarConfig.shirtColor === hex}
                      style={{ background: hex }}
                      onClick={() => patchConfig('shirtColor', hex)}
                    />
                  ))}
                </div>
              </div>

              <div className="primo-avatar-group">
                <span className="primo-avatar-group-lbl">
                  <FormattedMessage id="host.builder.collar" />
                </span>
                <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  {HOST_COLLAR_STYLES.map((col) => (
                    <button
                      key={col}
                      type="button"
                      className={`primo-chip${avatarConfig.collar === col ? ' primo-chip--active' : ''}`}
                      aria-pressed={avatarConfig.collar === col}
                      onClick={() => patchConfig('collar', col)}
                    >
                      <FormattedMessage id={`host.collar.${col}`} />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  style={{ minHeight: 36, fontSize: 13 }}
                  onClick={() => {
                    setAvatarConfig({ ...DEFAULT_HOST_AVATAR_CONFIG });
                    setPreviewMood(DEFAULT_HOST_AVATAR_CONFIG.defaultMood);
                  }}
                >
                  <FormattedMessage id="host.builder.reset" />
                </button>
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 8 }}>
              <PhotoFilterUploader
                mode="avatar"
                choice={filterChoice}
                onChoiceChange={handleFilterChoiceChange}
                candidates={candidates}
                onCandidatesChange={(next) => {
                  setCandidates(next);
                  setShowOwnPhotoError(false);
                  if (!next) {
                    clearPhotoFilterSession(sessionKey);
                  }
                }}
                ownPhotoConfirmed={ownPhotoConfirmed}
                onOwnPhotoConfirmedChange={(ok) => {
                  setOwnPhotoConfirmed(ok);
                  if (ok) setShowOwnPhotoError(false);
                }}
                bubbleText={bubbleText}
                onBubbleTextChange={(next) => {
                  setBubbleText(next);
                  setFeedback(null);
                }}
                existingImageUrl={savedAvatarUrl}
                onClearExisting={() => {
                  clearPhotoFilterSession(sessionKey);
                  setCandidates(null);
                  setSavedAvatarUrl(null);
                  setSavedPopArtGridUrl(null);
                  setShowPopArtGrid(false);
                  setAvatarMode('svg');
                }}
                showPopArtGridToggle
                showPopArtGrid={showPopArtGrid}
                onShowPopArtGridChange={setShowPopArtGrid}
                disabled={!isOwner || saving}
                inputTestId="host-photo-input"
                showOwnPhotoError={showOwnPhotoError}
              />
            </div>
          )}
        </fieldset>

        {/* Identity & greeting */}
        <fieldset className="primo-host-fieldset" disabled={!isOwner}>
          <legend className="primo-host-legend">
            <FormattedMessage id="host.sectionIdentity" />
          </legend>
          <div className="primo-avatar-grid-2">
            <label className="primo-field">
              <FormattedMessage id="host.fieldName" />
              <input
                type="text"
                className="primo-input"
                data-testid="host-name"
                maxLength={40}
                value={name}
                placeholder={intl.formatMessage({ id: 'host.fieldNamePlaceholder' })}
                onChange={(ev) => setName(ev.target.value)}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="host.fieldRole" />
              <input
                type="text"
                className="primo-input"
                data-testid="host-role"
                maxLength={40}
                value={role}
                placeholder={intl.formatMessage({ id: 'host.fieldRolePlaceholder' })}
                onChange={(ev) => setRole(ev.target.value)}
              />
            </label>
          </div>

          <label className="primo-field">
            <FormattedMessage id="host.fieldSince" />
            <input
              type="text"
              className="primo-input"
              data-testid="host-since"
              maxLength={60}
              value={since}
              placeholder={intl.formatMessage({ id: 'host.fieldSincePlaceholder' })}
              onChange={(ev) => setSince(ev.target.value)}
            />
          </label>

          <label className="primo-field">
            <FormattedMessage id="host.fieldHello" />
            <input
              type="text"
              className="primo-input"
              data-testid="host-hello"
              maxLength={120}
              value={hello}
              placeholder={intl.formatMessage({ id: 'host.fieldHelloPlaceholder' })}
              onChange={(ev) => setHello(ev.target.value)}
            />
          </label>
        </fieldset>

        {/* Recommendation (pick + why) */}
        <fieldset className="primo-host-fieldset" disabled={!isOwner}>
          <legend className="primo-host-legend">
            <FormattedMessage id="host.sectionPick" />
          </legend>
          <label className="primo-field">
            <FormattedMessage id="host.fieldPick" />
            <input
              type="text"
              className="primo-input"
              data-testid="host-pick"
              maxLength={60}
              value={pick}
              placeholder={intl.formatMessage({ id: 'host.fieldPickPlaceholder' })}
              onChange={(ev) => setPick(ev.target.value)}
            />
          </label>
          <label className="primo-field">
            <FormattedMessage id="host.fieldPickWhy" />
            <input
              type="text"
              className="primo-input"
              data-testid="host-pick-why"
              maxLength={140}
              value={pickWhy}
              placeholder={intl.formatMessage({ id: 'host.fieldPickWhyPlaceholder' })}
              onChange={(ev) => setPickWhy(ev.target.value)}
            />
          </label>
        </fieldset>

        {/* Story (max 600 chars) + handwritten note + 3 facts */}
        <fieldset className="primo-host-fieldset" disabled={!isOwner}>
          <legend className="primo-host-legend">
            <FormattedMessage id="host.sectionStory" />
          </legend>
          <label className="primo-field">
            <span>
              <FormattedMessage id="host.fieldWhy" />{' '}
              <small style={{ color: 'var(--p-muted)', fontWeight: 500 }}>
                ({why.length}/600)
              </small>
            </span>
            <textarea
              className="primo-textarea"
              data-testid="story-text"
              maxLength={600}
              rows={4}
              value={why}
              placeholder={intl.formatMessage({ id: 'host.fieldWhyPlaceholder' })}
              onChange={(ev) => setWhy(ev.target.value)}
            />
          </label>

          <label className="primo-field">
            <FormattedMessage id="host.fieldNote" />
            <textarea
              className="primo-textarea"
              data-testid="host-note"
              maxLength={200}
              rows={2}
              value={note}
              placeholder={intl.formatMessage({ id: 'host.fieldNotePlaceholder' })}
              onChange={(ev) => setNote(ev.target.value)}
            />
          </label>

          <div className="primo-stack" style={{ gap: 6 }}>
            <span className="primo-label" style={{ fontSize: 13.5, fontWeight: 700 }}>
              <FormattedMessage id="host.fieldFacts" />
            </span>
            {[0, 1, 2].map((idx) => (
              <input
                key={idx}
                type="text"
                className="primo-input"
                data-testid={`host-fact-${idx}`}
                maxLength={100}
                value={facts[idx] ?? ''}
                placeholder={intl.formatMessage(
                  { id: 'host.fieldFactPlaceholder' },
                  { number: idx + 1 },
                )}
                onChange={(ev) => {
                  const val = ev.target.value;
                  setFacts((prev) => {
                    const next: [string, string, string] = [prev[0], prev[1], prev[2]];
                    next[idx] = val;
                    return next;
                  });
                }}
              />
            ))}
          </div>
        </fieldset>

        {isOwner && (
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="story-save"
            disabled={saving}
          >
            <FormattedMessage id={saving ? 'common.loading' : 'common.save'} />
          </button>
        )}
      </form>
    </section>
  );
}
