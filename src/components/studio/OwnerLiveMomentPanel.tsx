import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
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
  computeLiveRemaining,
  isTimedPostActiveNow,
  LIVE_DURATIONS,
  LIVE_TEMPLATES,
  LIVE_TEXT_MAX,
  willLivePushBeDeferredPastEnd,
  type LiveDurationMinutes,
  type TimedPostFields,
} from '@/lib/spotlightLive';

export interface OwnerLiveMomentPanelProps {
  venueId: string;
  lookSlug: string;
  posts: TimedPostFields[];
  postStats: Record<string, PostReach>;
  /** Form id used when parent VenueActionDrawer renders the sticky submit button in footer. */
  formId?: string;
  /** Hide inline submit button when parent renders sticky footer submit button. */
  hideInlineSubmit?: boolean;
  onBusyChange?: (busy: boolean) => void;
  onSaved: () => Promise<void> | void;
  onToast?: (message: string) => void;
}

function durationLabelId(minutes: LiveDurationMinutes): string {
  switch (minutes) {
    case 30:
      return 'live.duration30';
    case 60:
      return 'live.duration60';
    case 120:
      return 'live.duration120';
    case 240:
      return 'live.duration240';
  }
}

export function OwnerLiveMomentPanel({
  venueId,
  lookSlug,
  posts,
  postStats,
  formId = 'owner-live-form',
  hideInlineSubmit = false,
  onBusyChange,
  onSaved,
  onToast,
}: OwnerLiveMomentPanelProps) {
  const intl = useIntl();
  const [nowMs, setNowMs] = useState(() => Date.now());

  const livePosts = useMemo(() => posts.filter((p) => p.type === 'live'), [posts]);
  const activeLive = useMemo(
    () => livePosts.find((p) => isTimedPostActiveNow(p, nowMs)) ?? null,
    [livePosts, nowMs],
  );
  const recentPastLives = useMemo(
    () => livePosts.filter((p) => p.id !== activeLive?.id).slice(0, 3),
    [livePosts, activeLive],
  );

  useEffect(() => {
    if (!activeLive?.ends_at) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [activeLive?.ends_at]);

  const [text, setText] = useState('');
  const [duration, setDuration] = useState<LiveDurationMinutes>(60);
  const [photoCandidates, setPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [photoChoice, setPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [photoBubbleText, setPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    onBusyChange?.(sending || stopping || Boolean(activeLive));
  }, [sending, stopping, activeLive, onBusyChange]);

  const remaining = useMemo(
    () => (activeLive ? computeLiveRemaining(activeLive.ends_at, nowMs) : null),
    [activeLive, nowMs],
  );
  const pushWillBeDeferredPastEnd = useMemo(
    () => willLivePushBeDeferredPastEnd(duration, new Date(nowMs)),
    [duration, nowMs],
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (activeLive) {
      setErrorMsg(intl.formatMessage({ id: 'live.activeExistsError' }));
      return;
    }

    const cleanText = text.trim();
    if (!cleanText) {
      setErrorMsg(intl.formatMessage({ id: 'live.textRequired' }));
      return;
    }

    if (photoCandidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setErrorMsg(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSending(true);
    setShowOwnPhotoError(false);

    let imageUrl: string | null = null;
    if (photoCandidates) {
      try {
        imageUrl = await uploadProcessedVenuePhoto(
          supabase,
          venueId,
          'post-live',
          await photoCandidates.getBlobForChoice(photoChoice, photoBubbleText),
        );
      } catch {
        setSending(false);
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const { error: rpcErr } = await supabase.rpc('start_live_moment', {
      p_venue_id: venueId,
      p_text: cleanText,
      p_duration_minutes: duration,
      p_image_url: imageUrl,
    });

    setSending(false);
    if (rpcErr) {
      if (rpcErr.code === '23505' || rpcErr.message?.includes('ACTIVE_LIVE_MOMENT_EXISTS')) {
        setErrorMsg(intl.formatMessage({ id: 'live.activeExistsError' }));
      } else {
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      }
      return;
    }

    setText('');
    setDuration(60);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setNowMs(Date.now());
    onToast?.(intl.formatMessage({ id: 'live.startedToast' }));
    await onSaved();
  };

  const handleConfirmStop = async () => {
    if (!activeLive) return;
    setStopping(true);
    setErrorMsg(null);
    const { error: rpcErr } = await supabase.rpc('stop_live_moment', {
      p_venue_id: venueId,
      p_post_id: activeLive.id,
    });
    setStopping(false);
    if (rpcErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setConfirmStop(false);
    onToast?.(intl.formatMessage({ id: 'live.stoppedToast' }));
    await onSaved();
  };

  const countdownLabel =
    remaining && !remaining.expired
      ? remaining.hours > 0
        ? intl.formatMessage(
            { id: 'live.countdownHourMin' },
            { hours: remaining.hours, minutes: remaining.minutes },
          )
        : remaining.totalMinutes <= 1
          ? intl.formatMessage({ id: 'live.countdownSec' }, { seconds: remaining.seconds })
          : intl.formatMessage({ id: 'live.countdownMin' }, { minutes: remaining.totalMinutes })
      : '';

  return (
    <section
      className="primo-card primo-card--calm primo-card--ribboned primo-stack"
      data-testid="owner-live-panel"
    >
      <div className="primo-studio-form-rib" aria-hidden="true">
        <DemoShardsSvg
          fill="var(--p-ribbon-1, #c2361f)"
          width={300}
          height={26}
          variant={lookSlug === 'cartoon' ? 'cartoon' : 'refined'}
        />
      </div>

      <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="primo-heading" style={{ margin: 0, fontSize: 19 }}>
          <FormattedMessage id="live.title" />
        </h2>
        <span className="primo-badge">
          <FormattedMessage id="live.badge" />
        </span>
      </div>

      {errorMsg && (
        <div className="primo-banner primo-banner--err" role="alert">
          {errorMsg}
        </div>
      )}

      {activeLive ? (
        <div
          className="primo-live-active-box primo-stack"
          data-testid="owner-live-active"
          style={{ gap: 10 }}
        >
          <div className="primo-row" style={{ gap: 10, alignItems: 'flex-start' }}>
            {activeLive.image_url && (
              <img
                src={activeLive.image_url}
                alt={activeLive.title}
                className="primo-live-thumb"
              />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="primo-row" style={{ gap: 6, alignItems: 'center', marginBottom: 4 }}>
                <span className="primo-live-dot" aria-hidden="true" />
                <span className="primo-badge">
                  <FormattedMessage id="live.activeLabel" />
                </span>
                {countdownLabel && (
                  <small style={{ fontWeight: 700, color: 'var(--p-muted)' }}>
                    {countdownLabel}
                  </small>
                )}
              </div>
              <strong style={{ display: 'block', fontSize: 15.5 }}>{activeLive.title}</strong>
              <PostReachLine postId={activeLive.id} reach={postStats[activeLive.id]} />
            </div>
          </div>

          {!confirmStop ? (
            <button
              type="button"
              className="primo-btn primo-btn-danger"
              data-testid="live-stop"
              disabled={stopping}
              onClick={() => setConfirmStop(true)}
            >
              <FormattedMessage id="live.stopCta" />
            </button>
          ) : (
            <div className="primo-banner primo-banner--err primo-stack" style={{ gap: 8 }}>
              <p style={{ margin: 0, fontSize: 13.5 }}>
                <FormattedMessage id="live.stopConfirm" />
              </p>
              <div className="primo-row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  style={{ flex: 1 }}
                  onClick={() => setConfirmStop(false)}
                >
                  <FormattedMessage id="live.stopConfirmNo" />
                </button>
                <button
                  type="button"
                  className="primo-btn primo-btn-danger"
                  style={{ flex: 1 }}
                  data-testid="confirm-yes"
                  disabled={stopping}
                  onClick={() => void handleConfirmStop()}
                >
                  <FormattedMessage id="live.stopConfirmYes" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="primo-stack" style={{ gap: 10 }}>
          <div className="primo-stack" style={{ gap: 6 }}>
            <span className="primo-label" style={{ fontSize: 13.5, fontWeight: 700 }}>
              <FormattedMessage id="live.templatesLabel" />
            </span>
            <div className="primo-live-templates">
              {LIVE_TEMPLATES.map((tpl) => {
                const label = intl.formatMessage({ id: tpl.labelId });
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    className="primo-btn primo-btn-secondary primo-live-pill"
                    data-testid={tpl.testId}
                    aria-pressed={text === label}
                    onClick={() => setText(label)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="primo-field">
            <span className="primo-row" style={{ justifyContent: 'space-between' }}>
              <FormattedMessage id="live.textLabel" />
              <small style={{ color: 'var(--p-muted)', fontWeight: 600 }}>
                {text.length}/{LIVE_TEXT_MAX}
              </small>
            </span>
            <input
              className="primo-input"
              data-testid="live-text"
              value={text}
              maxLength={LIVE_TEXT_MAX}
              placeholder={intl.formatMessage({ id: 'live.textPlaceholder' })}
              onChange={(ev) => setText(ev.target.value)}
              required
            />
          </label>

          <div className="primo-stack" style={{ gap: 6 }}>
            <span className="primo-label" style={{ fontSize: 13.5, fontWeight: 700 }}>
              <FormattedMessage id="live.durationLabel" />
            </span>
            <div className="primo-live-durations">
              {LIVE_DURATIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  className={`primo-btn ${duration === mins ? 'primo-btn-primary' : 'primo-btn-secondary'} primo-live-pill`}
                  data-testid={`live-duration-${mins}`}
                  aria-pressed={duration === mins}
                  onClick={() => setDuration(mins)}
                >
                  <FormattedMessage id={durationLabelId(mins)} />
                </button>
              ))}
            </div>
          </div>

          {pushWillBeDeferredPastEnd && (
            <p className="primo-banner primo-banner--ok" style={{ margin: 0, fontSize: 13 }}>
              <FormattedMessage id="live.quietHoursHint" />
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
            disabled={sending}
            inputTestId="live-photo-input"
            showOwnPhotoError={showOwnPhotoError}
          />

          {!hideInlineSubmit && (
            <div className="primo-studio-sticky-bar">
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="live-send"
                disabled={sending}
              >
                <FormattedMessage id="live.sendCta" />
              </button>
            </div>
          )}
        </form>
      )}

      {recentPastLives.length > 0 && (
        <div className="primo-stack" style={{ gap: 6 }}>
          <strong style={{ fontSize: 13, color: 'var(--p-muted)' }}>
            <FormattedMessage id="live.historyTitle" />
          </strong>
          <ul className="primo-list">
            {recentPastLives.map((p) => (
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
