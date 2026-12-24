import { useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { PostReachLine } from '@/components/studio/PostReachLine';
import type { PostReach } from '@/lib/postReach';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import { DEFAULT_POP_ART_BUBBLE_TEXT, type PhotoFilterChoice } from '@/lib/photoFilterSession';
import { getBrusselsTimeHm } from '@/lib/spotlightLive';
import {
  getDefaultTodayDealEndHm,
  isTodayDealActiveNow,
  isTodayDealEndValid,
  resolveTodayDealEndIso,
  TODAY_DEAL_BODY_MAX,
  TODAY_DEAL_TITLE_MAX,
  type ModulePostRow,
} from '@/lib/venueModules';

export interface OwnerTodayDealPanelProps {
  venueId: string;
  lookSlug: string;
  posts: ModulePostRow[];
  postStats: Record<string, PostReach>;
  onSaved: () => Promise<void> | void;
  onToast?: (message: string) => void;
}

/**
 * Owner composer for Vandaag-deal (P22 §3).
 * Same-day Europe/Brussels end time (max 23:59), max 1 active deal per venue.
 */
export function OwnerTodayDealPanel({
  venueId,
  lookSlug,
  posts,
  postStats,
  onSaved,
  onToast,
}: OwnerTodayDealPanelProps) {
  const intl = useIntl();

  const activeDeal = useMemo(
    () => posts.find((p) => isTodayDealActiveNow(p)) ?? null,
    [posts],
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [endHm, setEndHm] = useState(() => getDefaultTodayDealEndHm());
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [photoCandidates, setPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [photoChoice, setPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [photoBubbleText, setPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const formLockedByActive = Boolean(activeDeal) && editingId === null;

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setEndHm(getDefaultTodayDealEndHm());
    setExistingImageUrl(null);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setErrorMsg(null);
  };

  const beginEdit = () => {
    if (!activeDeal) return;
    setEditingId(activeDeal.id);
    setTitle(activeDeal.title);
    setBody(activeDeal.body ?? '');
    if (activeDeal.ends_at) {
      setEndHm(getBrusselsTimeHm(activeDeal.ends_at));
    }
    setExistingImageUrl(activeDeal.image_url ?? null);
    setPhotoCandidates(null);
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setErrorMsg(null);
  };

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setErrorMsg(null);

    if (formLockedByActive) {
      setErrorMsg(intl.formatMessage({ id: 'todayDeal.activeExistsError' }));
      return;
    }

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg(intl.formatMessage({ id: 'todayDeal.titleRequired' }));
      return;
    }

    let endsAtIso: string;
    try {
      endsAtIso = resolveTodayDealEndIso(endHm);
    } catch {
      setErrorMsg(intl.formatMessage({ id: 'todayDeal.windowInvalid' }));
      return;
    }

    if (!isTodayDealEndValid(endsAtIso)) {
      setErrorMsg(intl.formatMessage({ id: 'todayDeal.windowPastError' }));
      return;
    }

    if (photoCandidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setErrorMsg(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSaving(true);
    let imageUrl: string | null = existingImageUrl;
    if (photoCandidates) {
      try {
        imageUrl = await uploadProcessedVenuePhoto(
          supabase,
          venueId,
          'post-today-deal',
          await photoCandidates.getBlobForChoice(photoChoice, photoBubbleText),
        );
      } catch {
        setSaving(false);
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const { error: rpcErr } = await supabase.rpc('save_today_deal', {
      p_venue_id: venueId,
      p_title: cleanTitle,
      p_ends_at: endsAtIso,
      p_body: body.trim(),
      p_image_url: imageUrl,
      p_post_id: editingId,
    });

    setSaving(false);
    if (rpcErr) {
      if (rpcErr.code === '23505' || rpcErr.message?.includes('ACTIVE_TODAY_DEAL_EXISTS')) {
        setErrorMsg(intl.formatMessage({ id: 'todayDeal.activeExistsError' }));
      } else if (rpcErr.message?.includes('INVALID_TODAY_DEAL_WINDOW')) {
        setErrorMsg(intl.formatMessage({ id: 'todayDeal.windowPastError' }));
      } else {
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      }
      return;
    }

    resetForm();
    onToast?.(intl.formatMessage({ id: 'todayDeal.savedToast' }));
    await onSaved();
  };

  const handleStop = async () => {
    if (!activeDeal) return;
    setStopping(true);
    setErrorMsg(null);
    const { error: rpcErr } = await supabase.rpc('stop_today_deal', {
      p_venue_id: venueId,
      p_post_id: activeDeal.id,
    });
    setStopping(false);
    if (rpcErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    if (editingId === activeDeal.id) resetForm();
    onToast?.(intl.formatMessage({ id: 'todayDeal.stoppedToast' }));
    await onSaved();
  };

  return (
    <section
      className="primo-card primo-card--calm primo-card--ribboned primo-stack"
      data-testid="owner-today-deal-panel"
    >
      <div className="primo-studio-form-rib" aria-hidden="true">
        <DemoShardsSvg
          fill="var(--p-ribbon-3, #e67e22)"
          width={300}
          height={26}
          variant={lookSlug === 'cartoon' ? 'cartoon' : 'refined'}
        />
      </div>

      <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="primo-heading" style={{ margin: 0, fontSize: 19 }}>
          <FormattedMessage id="todayDeal.title" />
        </h2>
        <span className="primo-badge">
          <FormattedMessage id="todayDeal.badge" />
        </span>
      </div>

      {errorMsg && (
        <div className="primo-banner primo-banner--err" role="alert">
          {errorMsg}
        </div>
      )}

      {activeDeal && (
        <div
          className="primo-spotlight-active-box primo-stack"
          data-testid="owner-today-deal-active"
          style={{ gap: 8 }}
        >
          <div className="primo-row" style={{ gap: 10, alignItems: 'flex-start' }}>
            {activeDeal.image_url && (
              <img src={activeDeal.image_url} alt={activeDeal.title} className="primo-live-thumb" />
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <span className="primo-badge" style={{ marginBottom: 4 }}>
                <FormattedMessage
                  id="todayDeal.untilTime"
                  values={{ time: activeDeal.ends_at ? getBrusselsTimeHm(activeDeal.ends_at) : '23:59' }}
                />
              </span>
              <strong style={{ display: 'block', fontSize: 15.5 }}>{activeDeal.title}</strong>
              {activeDeal.body && (
                <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{activeDeal.body}</p>
              )}
              <PostReachLine postId={activeDeal.id} reach={postStats[activeDeal.id]} />
            </div>
          </div>

          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
              data-testid="today-deal-edit"
              onClick={beginEdit}
            >
              <FormattedMessage id="todayDeal.editCta" />
            </button>
            <button
              type="button"
              className="primo-btn primo-btn-danger"
              style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
              data-testid="today-deal-stop"
              disabled={stopping}
              onClick={() => void handleStop()}
            >
              <FormattedMessage id="todayDeal.stopCta" />
            </button>
          </div>
        </div>
      )}

      {formLockedByActive ? (
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
          <FormattedMessage id="todayDeal.maxOneHint" />
        </p>
      ) : (
        <form onSubmit={(ev) => void handleSubmit(ev)} className="primo-stack" style={{ gap: 10 }}>
          <label className="primo-field">
            <FormattedMessage id="todayDeal.titleLabel" />
            <input
              className="primo-input"
              data-testid="today-deal-title"
              value={title}
              maxLength={TODAY_DEAL_TITLE_MAX}
              placeholder={intl.formatMessage({ id: 'todayDeal.titlePlaceholder' })}
              onChange={(ev) => setTitle(ev.target.value)}
              required
            />
          </label>

          <label className="primo-field">
            <FormattedMessage id="todayDeal.endTimeLabel" />
            <input
              type="time"
              className="primo-input"
              data-testid="today-deal-end-time"
              max="23:59"
              value={endHm}
              onChange={(ev) => setEndHm(ev.target.value)}
              required
            />
            <small style={{ fontSize: 12, color: 'var(--p-muted)' }}>
              <FormattedMessage id="todayDeal.endTimeHint" />
            </small>
          </label>

          <label className="primo-field">
            <span className="primo-row" style={{ justifyContent: 'space-between' }}>
              <FormattedMessage id="todayDeal.bodyLabel" />
              <small style={{ color: 'var(--p-muted)', fontWeight: 600 }}>
                {body.length}/{TODAY_DEAL_BODY_MAX}
              </small>
            </span>
            <textarea
              className="primo-textarea"
              data-testid="today-deal-body"
              value={body}
              maxLength={TODAY_DEAL_BODY_MAX}
              rows={2}
              placeholder={intl.formatMessage({ id: 'todayDeal.bodyPlaceholder' })}
              onChange={(ev) => setBody(ev.target.value)}
            />
          </label>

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
            inputTestId="today-deal-photo-input"
            showOwnPhotoError={showOwnPhotoError}
          />

          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <button
              type="submit"
              className="primo-btn primo-btn-primary"
              data-testid="today-deal-save"
              disabled={saving}
            >
              <FormattedMessage id={editingId ? 'todayDeal.updateCta' : 'todayDeal.saveCta'} />
            </button>
            {editingId && (
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={resetForm}
              >
                <FormattedMessage id="common.cancel" />
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
