import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useLocale } from '@/i18n/LocaleProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { PostReachLine } from '@/components/studio/PostReachLine';
import type { PostReach } from '@/lib/postReach';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  DEFAULT_POP_ART_BUBBLE_TEXT,
  type PhotoFilterChoice,
} from '@/lib/photoFilterSession';
import {
  ARTIST_PLATFORM_META,
  extractDisplayHost,
  formatSpotlightSchedule,
  getBrusselsDateYmd,
  getBrusselsTimeHm,
  isTimedPostActiveNow,
  normalizeSpotlightLinks,
  parseAndValidateArtistLinks,
  resolveSpotlightWindow,
  SPOTLIGHT_BODY_MAX,
  SPOTLIGHT_TITLE_MAX,
  type SpotlightAttendee,
  type SpotlightAttendeesResponse,
  type TimedPostFields,
} from '@/lib/spotlightLive';

export interface OwnerSpotlightPanelProps {
  venueId: string;
  lookSlug: string;
  posts: TimedPostFields[];
  postStats: Record<string, PostReach>;
  /** Form id used when parent VenueActionDrawer renders the sticky submit button in footer. */
  formId?: string;
  /** Hide the inline submit button when parent renders a sticky footer submit button. */
  hideInlineSubmit?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onSaved: () => Promise<void> | void;
  onToast?: (message: string) => void;
}

export function OwnerSpotlightPanel({
  venueId,
  lookSlug,
  posts,
  postStats,
  formId = 'owner-spotlight-form',
  hideInlineSubmit = false,
  onBusyChange,
  onSaved,
  onToast,
}: OwnerSpotlightPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();

  const spotlightPosts = useMemo(
    () => posts.filter((p) => p.type === 'spotlight'),
    [posts],
  );
  const activeSpotlight = useMemo(
    () => spotlightPosts.find((p) => isTimedPostActiveNow(p)) ?? null,
    [spotlightPosts],
  );
  const recentPastSpotlights = useMemo(
    () => spotlightPosts.filter((p) => p.id !== activeSpotlight?.id).slice(0, 3),
    [spotlightPosts, activeSpotlight],
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [dateYmd, setDateYmd] = useState(() => getBrusselsDateYmd());
  const [startHm, setStartHm] = useState('20:00');
  const [endHm, setEndHm] = useState('23:00');
  const [body, setBody] = useState('');
  const [linksRaw, setLinksRaw] = useState('');
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [photoCandidates, setPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [photoChoice, setPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [photoBubbleText, setPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [attendeeCount, setAttendeeCount] = useState(0);
  const [attendees, setAttendees] = useState<SpotlightAttendee[]>([]);
  const [attendeesOpen, setAttendeesOpen] = useState(false);

  const loadAttendees = useCallback(async (postId: string) => {
    if (!isSupabaseConfigured) return;
    const { data, error } = await supabase.rpc('list_spotlight_attendees', { p_post_id: postId });
    if (error || !data) return;
    const parsed = data as SpotlightAttendeesResponse;
    setAttendeeCount(Number(parsed.count) || 0);
    setAttendees(Array.isArray(parsed.attendees) ? parsed.attendees : []);
  }, []);

  useEffect(() => {
    if (!activeSpotlight) {
      setAttendeeCount(0);
      setAttendees([]);
      setAttendeesOpen(false);
      return;
    }
    void loadAttendees(activeSpotlight.id);
  }, [activeSpotlight, loadAttendees]);

  useEffect(() => {
    onBusyChange?.(saving || stopping || (Boolean(activeSpotlight) && editingId === null));
  }, [saving, stopping, activeSpotlight, editingId, onBusyChange]);

  const parsedLinks = useMemo(() => parseAndValidateArtistLinks(linksRaw), [linksRaw]);
  const rollsOverMidnight = endHm <= startHm;
  const formLockedByActive = Boolean(activeSpotlight) && editingId === null;

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setDateYmd(getBrusselsDateYmd());
    setStartHm('20:00');
    setEndHm('23:00');
    setBody('');
    setLinksRaw('');
    setExistingImageUrl(null);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setErrorMsg(null);
  };

  const beginEditActive = () => {
    if (!activeSpotlight) return;
    setEditingId(activeSpotlight.id);
    setTitle(activeSpotlight.title);
    setBody(activeSpotlight.body ?? '');
    if (activeSpotlight.starts_at) {
      setDateYmd(getBrusselsDateYmd(new Date(activeSpotlight.starts_at)));
      setStartHm(getBrusselsTimeHm(activeSpotlight.starts_at));
    }
    if (activeSpotlight.ends_at) {
      setEndHm(getBrusselsTimeHm(activeSpotlight.ends_at));
    }
    const existingLinks = normalizeSpotlightLinks(activeSpotlight.links);
    setLinksRaw(existingLinks.map((l) => l.url).join('\n'));
    setExistingImageUrl(activeSpotlight.image_url ?? null);
    setPhotoCandidates(null);
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setErrorMsg(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (formLockedByActive) {
      setErrorMsg(intl.formatMessage({ id: 'spotlight.activeExistsError' }));
      return;
    }

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg(intl.formatMessage({ id: 'spotlight.nameRequired' }));
      return;
    }

    if (parsedLinks.invalid.length > 0 || parsedLinks.tooMany) {
      setErrorMsg(
        intl.formatMessage(
          { id: 'spotlight.linksInvalid' },
          { value: parsedLinks.invalid[0] ?? '' },
        ),
      );
      return;
    }

    if (photoCandidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setErrorMsg(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    let startsAtIso: string;
    let endsAtIso: string;
    try {
      const win = resolveSpotlightWindow(dateYmd, startHm, endHm);
      startsAtIso = win.startsAtIso;
      endsAtIso = win.endsAtIso;
    } catch {
      setErrorMsg(intl.formatMessage({ id: 'spotlight.windowInvalid' }));
      return;
    }

    if (Date.parse(endsAtIso) <= Date.now()) {
      setErrorMsg(intl.formatMessage({ id: 'spotlight.windowPastError' }));
      return;
    }

    setSaving(true);
    setShowOwnPhotoError(false);

    let imageUrl: string | null = existingImageUrl;
    if (photoCandidates) {
      try {
        imageUrl = await uploadProcessedVenuePhoto(
          supabase,
          venueId,
          'post-spotlight',
          await photoCandidates.getBlobForChoice(photoChoice, photoBubbleText),
        );
      } catch {
        setSaving(false);
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const { error: rpcErr } = await supabase.rpc('save_spotlight', {
      p_venue_id: venueId,
      p_title: cleanTitle,
      p_starts_at: startsAtIso,
      p_ends_at: endsAtIso,
      p_body: body.trim(),
      p_image_url: imageUrl,
      p_links: parsedLinks.links,
      p_post_id: editingId,
    });

    setSaving(false);
    if (rpcErr) {
      if (rpcErr.code === '23505' || rpcErr.message?.includes('ACTIVE_SPOTLIGHT_EXISTS')) {
        setErrorMsg(intl.formatMessage({ id: 'spotlight.activeExistsError' }));
      } else if (
        rpcErr.message?.includes('DISALLOWED_SPOTLIGHT_LINK') ||
        rpcErr.message?.includes('INVALID_SPOTLIGHT_LINK')
      ) {
        setErrorMsg(intl.formatMessage({ id: 'spotlight.linksInvalid' }, { value: '' }));
      } else if (rpcErr.message?.includes('INVALID_SPOTLIGHT_WINDOW')) {
        setErrorMsg(intl.formatMessage({ id: 'spotlight.windowPastError' }));
      } else {
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      }
      return;
    }

    resetForm();
    onToast?.(intl.formatMessage({ id: 'spotlight.savedToast' }));
    await onSaved();
  };

  const handleStopSpotlight = async () => {
    if (!activeSpotlight) return;
    setStopping(true);
    setErrorMsg(null);
    const { error: rpcErr } = await supabase.rpc('stop_spotlight', {
      p_venue_id: venueId,
      p_post_id: activeSpotlight.id,
    });
    setStopping(false);
    if (rpcErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    if (editingId === activeSpotlight.id) resetForm();
    onToast?.(intl.formatMessage({ id: 'spotlight.stoppedToast' }));
    await onSaved();
  };

  return (
    <section
      className="primo-card primo-card--calm primo-card--ribboned primo-stack"
      data-testid="owner-spotlight-panel"
    >
      <div className="primo-studio-form-rib" aria-hidden="true">
        <DemoShardsSvg
          fill="var(--p-ribbon-2, #2f6fe0)"
          width={300}
          height={26}
          variant={lookSlug === 'cartoon' ? 'cartoon' : 'refined'}
        />
      </div>

      <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="primo-heading" style={{ margin: 0, fontSize: 19 }}>
          <FormattedMessage id="spotlight.title" />
        </h2>
        <span className="primo-badge">
          <FormattedMessage id="spotlight.badge" />
        </span>
      </div>

      {errorMsg && (
        <div className="primo-banner primo-banner--err" role="alert">
          {errorMsg}
        </div>
      )}

      {activeSpotlight && (
        <div
          className="primo-spotlight-active-box primo-stack"
          data-testid="owner-spotlight-active"
          style={{ gap: 8 }}
        >
          <div className="primo-row" style={{ gap: 10, alignItems: 'flex-start' }}>
            {activeSpotlight.image_url && (
              <img
                src={activeSpotlight.image_url}
                alt={activeSpotlight.title}
                className="primo-live-thumb"
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <span className="primo-badge" style={{ marginBottom: 4 }}>
                <FormattedMessage id="spotlight.activeLabel" />
              </span>
              <strong style={{ display: 'block', fontSize: 15.5 }}>{activeSpotlight.title}</strong>
              <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--p-muted)' }}>
                {formatSpotlightSchedule(activeSpotlight.starts_at, activeSpotlight.ends_at, locale)}
              </p>
              {activeSpotlight.body && (
                <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{activeSpotlight.body}</p>
              )}
              <PostReachLine postId={activeSpotlight.id} reach={postStats[activeSpotlight.id]} />
            </div>
          </div>

          <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              style={{ minHeight: 36, fontSize: 13, padding: '4px 12px' }}
              data-testid="spot-attendees-toggle"
              aria-expanded={attendeesOpen}
              onClick={() => setAttendeesOpen((v) => !v)}
            >
              <FormattedMessage id="spotlight.goingCount" values={{ count: attendeeCount }} />
            </button>
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                data-testid="spot-edit"
                onClick={beginEditActive}
              >
                <FormattedMessage id="spotlight.editCta" />
              </button>
              <button
                type="button"
                className="primo-btn primo-btn-danger"
                style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                data-testid="spot-off"
                disabled={stopping}
                onClick={() => void handleStopSpotlight()}
              >
                <FormattedMessage id="spotlight.stopCta" />
              </button>
            </div>
          </div>

          {attendeesOpen && (
            <div className="primo-stack" style={{ gap: 4 }} data-testid="spot-attendees-list">
              <strong style={{ fontSize: 13 }}>
                <FormattedMessage id="spotlight.attendeesTitle" />
              </strong>
              {attendees.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--p-muted)' }}>
                  <FormattedMessage id="spotlight.attendeesEmpty" />
                </p>
              ) : (
                <ul className="primo-list">
                  {attendees.map((att) => (
                    <li key={att.user_id} className="primo-list-item" style={{ padding: '6px 10px', fontSize: 13.5 }}>
                      {att.display_name}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {formLockedByActive ? (
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
          <FormattedMessage id="spotlight.maxOneHint" />
        </p>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="primo-stack" style={{ gap: 10 }}>
          {editingId && (
            <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 13.5 }}>
                <FormattedMessage id="spotlight.editingHint" />
              </strong>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
                onClick={resetForm}
              >
                <FormattedMessage id="common.cancel" />
              </button>
            </div>
          )}

          <label className="primo-field">
            <FormattedMessage id="spotlight.nameLabel" />
            <input
              className="primo-input"
              data-testid="spot-name"
              value={title}
              maxLength={SPOTLIGHT_TITLE_MAX}
              placeholder={intl.formatMessage({ id: 'spotlight.namePlaceholder' })}
              onChange={(ev) => setTitle(ev.target.value)}
              required
            />
          </label>

          <div className="primo-spotlight-time-grid">
            <label className="primo-field">
              <FormattedMessage id="spotlight.dateLabel" />
              <input
                type="date"
                className="primo-input"
                data-testid="spot-date"
                value={dateYmd}
                onChange={(ev) => setDateYmd(ev.target.value)}
                required
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="spotlight.startLabel" />
              <input
                type="time"
                className="primo-input"
                data-testid="spot-time"
                value={startHm}
                onChange={(ev) => setStartHm(ev.target.value)}
                required
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="spotlight.endLabel" />
              <input
                type="time"
                className="primo-input"
                data-testid="spot-end-time"
                value={endHm}
                onChange={(ev) => setEndHm(ev.target.value)}
                required
              />
            </label>
          </div>
          {rollsOverMidnight && (
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
              <FormattedMessage id="spotlight.nextDayHint" values={{ time: endHm }} />
            </p>
          )}

          <label className="primo-field">
            <span className="primo-row" style={{ justifyContent: 'space-between' }}>
              <FormattedMessage id="spotlight.bodyLabel" />
              <small style={{ color: 'var(--p-muted)', fontWeight: 600 }}>
                {body.length}/{SPOTLIGHT_BODY_MAX}
              </small>
            </span>
            <textarea
              className="primo-textarea"
              data-testid="spot-body"
              value={body}
              maxLength={SPOTLIGHT_BODY_MAX}
              rows={3}
              placeholder={intl.formatMessage({ id: 'spotlight.bodyPlaceholder' })}
              onChange={(ev) => setBody(ev.target.value)}
            />
          </label>

          <label className="primo-field">
            <FormattedMessage id="spotlight.linksLabel" />
            <textarea
              className="primo-textarea"
              data-testid="artist-links"
              value={linksRaw}
              rows={3}
              placeholder={intl.formatMessage({ id: 'spotlight.linksPlaceholder' })}
              onChange={(ev) => setLinksRaw(ev.target.value)}
            />
            <small style={{ fontSize: 12, color: 'var(--p-muted)' }}>
              <FormattedMessage id="spotlight.linksHint" />
            </small>
          </label>

          {parsedLinks.links.length > 0 && (
            <div className="primo-spotlight-links-preview">
              {parsedLinks.links.map((link) => {
                const meta = ARTIST_PLATFORM_META[link.platform];
                return (
                  <span key={link.url} className="primo-badge">
                    <span
                      className="primo-platform-dot"
                      style={{ background: meta.color }}
                      aria-hidden="true"
                    />
                    {meta.label} · {extractDisplayHost(link.url)}
                  </span>
                );
              })}
            </div>
          )}

          {parsedLinks.invalid.length > 0 && (
            <p className="primo-banner primo-banner--err" style={{ margin: 0, fontSize: 13 }}>
              <FormattedMessage
                id="spotlight.linksInvalid"
                values={{ value: parsedLinks.invalid[0] }}
              />
            </p>
          )}

          <PhotoFilterUploader
            mode="media"
            choice={photoChoice}
            onChoiceChange={setPhotoChoice}
            candidates={photoCandidates}
            onCandidatesChange={(next) => {
              setPhotoCandidates(next);
              setShowOwnPhotoError(false);
            }}
            ownPhotoConfirmed={ownPhotoConfirmed}
            onOwnPhotoConfirmedChange={(ok) => {
              setOwnPhotoConfirmed(ok);
              if (ok) setShowOwnPhotoError(false);
            }}
            bubbleText={photoBubbleText}
            onBubbleTextChange={setPhotoBubbleText}
            existingImageUrl={existingImageUrl}
            onClearExisting={() => setExistingImageUrl(null)}
            disabled={saving}
            inputTestId="spot-photo-input"
            showOwnPhotoError={showOwnPhotoError}
          />

          {!hideInlineSubmit && (
            <div className="primo-studio-sticky-bar">
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="spot-save"
                disabled={saving}
              >
                <FormattedMessage id={editingId ? 'spotlight.updateCta' : 'spotlight.saveCta'} />
              </button>
            </div>
          )}
        </form>
      )}

      {recentPastSpotlights.length > 0 && (
        <div className="primo-stack" style={{ gap: 6 }}>
          <strong style={{ fontSize: 13, color: 'var(--p-muted)' }}>
            <FormattedMessage id="spotlight.historyTitle" />
          </strong>
          <ul className="primo-list">
            {recentPastSpotlights.map((p) => (
              <li key={p.id} className="primo-list-item">
                <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{p.title}</strong>
                  <span className="primo-badge">
                    <FormattedMessage id="spotlight.endedBadge" />
                  </span>
                </div>
                <PostReachLine postId={p.id} reach={postStats[p.id]} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
