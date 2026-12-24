import { useState, type ChangeEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { VenueEmblem } from '@/components/chrome/VenueEmblem';
import {
  prepareVenueEmblem,
  removeVenueEmblem,
  uploadAndSaveVenueEmblem,
  type PreparedEmblem,
} from '@/lib/emblemUpload';

export interface StudioEmblemPanelProps {
  venueId: string;
  venueName: string;
  logoUrl?: string | null;
  isOwner: boolean;
  onSaved: () => Promise<void> | void;
}

/**
 * Studio -> Instellingen -> "Embleem" (P22 §5b).
 * Reuses venues.logo_url and VenueEmblem component from P21.
 * Accepts PNG/JPG/WebP/SVG (rasterized client-side to 512x512 PNG/WebP, < 150 KB).
 * Owner-only write; removable back to neutral monogram.
 */
export function StudioEmblemPanel({
  venueId,
  venueName,
  logoUrl,
  isOwner,
  onSaved,
}: StudioEmblemPanelProps) {
  const intl = useIntl();
  const [prepared, setPrepared] = useState<PreparedEmblem | null>(null);
  const [ownConfirmed, setOwnConfirmed] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setProcessing(true);
    setError(null);
    setFeedback(null);
    setOwnConfirmed(false);

    try {
      const next = await prepareVenueEmblem(file);
      setPrepared(next);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_EMBLEM_TYPE') {
        setError(intl.formatMessage({ id: 'emblem.invalidType' }));
      } else if (code === 'EMBLEM_TOO_LARGE' || code === 'FILE_TOO_LARGE') {
        setError(intl.formatMessage({ id: 'emblem.tooLarge' }));
      } else {
        setError(intl.formatMessage({ id: 'errors.generic' }));
      }
      setPrepared(null);
    } finally {
      setProcessing(false);
      ev.target.value = '';
    }
  };

  const handleSave = async () => {
    if (!isOwner || !prepared || saving) return;
    if (!ownConfirmed) {
      setError(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      await uploadAndSaveVenueEmblem(supabase, venueId, prepared);
      setPrepared(null);
      setOwnConfirmed(false);
      setFeedback(intl.formatMessage({ id: 'emblem.savedToast' }));
      await onSaved();
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!isOwner || !logoUrl || removing) return;
    setRemoving(true);
    setError(null);
    setFeedback(null);
    try {
      await removeVenueEmblem(supabase, venueId);
      setPrepared(null);
      setOwnConfirmed(false);
      setFeedback(intl.formatMessage({ id: 'emblem.removedToast' }));
      await onSaved();
    } catch {
      setError(intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setRemoving(false);
    }
  };

  const effectivePreview = prepared ? prepared.previewDataUrl : logoUrl ?? null;

  return (
    <section
      className="primo-card primo-card--calm primo-stack"
      data-testid="studio-emblem-panel"
      style={{ gap: 12 }}
    >
      <div className="primo-stack" style={{ gap: 4 }}>
        <h2 className="primo-heading" style={{ margin: 0, fontSize: 18 }}>
          <FormattedMessage id="emblem.title" />
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
          <FormattedMessage id="emblem.hint" />
        </p>
      </div>

      {!isOwner && (
        <p className="primo-banner" role="status" style={{ margin: 0, fontSize: 13 }}>
          <FormattedMessage id="emblem.ownerOnlyHint" />
        </p>
      )}

      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}
      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status">
          {feedback}
        </div>
      )}

      <div className="primo-row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="primo-emblem-preview-box" data-testid="emblem-preview">
          <VenueEmblem name={venueName} logoUrl={effectivePreview} size="md" />
        </div>
        <div className="primo-stack" style={{ gap: 6, flex: 1, minWidth: 180 }}>
          <strong style={{ fontSize: 14 }}>{venueName}</strong>
          <small style={{ color: 'var(--p-muted)', fontSize: 12.5 }}>
            {prepared ? (
              <FormattedMessage
                id="emblem.readySize"
                values={{ kb: Math.max(1, Math.round(prepared.sizeBytes / 1024)) }}
              />
            ) : logoUrl ? (
              <FormattedMessage id="emblem.activeHint" />
            ) : (
              <FormattedMessage id="emblem.monogramHint" />
            )}
          </small>
        </div>
      </div>

      {isOwner && (
        <div className="primo-stack" style={{ gap: 10 }}>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label className="primo-btn primo-btn-secondary primo-photo-upload-trigger">
              <span>
                <FormattedMessage id="emblem.chooseButton" />
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
                className="primo-sr-only"
                data-testid="emblem-file-input"
                disabled={processing || saving || removing}
                onChange={(ev) => void handleFileChange(ev)}
              />
            </label>

            {logoUrl && !prepared && (
              <button
                type="button"
                className="primo-btn primo-btn-danger"
                data-testid="emblem-remove-btn"
                disabled={saving || removing}
                onClick={() => void handleRemove()}
              >
                <FormattedMessage id="emblem.removeButton" />
              </button>
            )}
          </div>

          {processing && (
            <p role="status" style={{ margin: 0, fontSize: 13 }}>
              <FormattedMessage id="photo.processing" />
            </p>
          )}

          {prepared && (
            <div className="primo-stack" style={{ gap: 8 }}>
              <label className="primo-checkbox-row">
                <input
                  type="checkbox"
                  checked={ownConfirmed}
                  data-testid="emblem-own-confirm"
                  disabled={saving}
                  onChange={(ev) => setOwnConfirmed(ev.target.checked)}
                />
                <span>
                  <FormattedMessage id="emblem.ownConfirm" />
                </span>
              </label>
              <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="emblem-save-btn"
                  disabled={saving || !ownConfirmed}
                  onClick={() => void handleSave()}
                >
                  <FormattedMessage id="emblem.saveButton" />
                </button>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  disabled={saving}
                  onClick={() => {
                    setPrepared(null);
                    setOwnConfirmed(false);
                  }}
                >
                  <FormattedMessage id="common.cancel" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
