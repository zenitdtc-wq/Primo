import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useLook } from '@/components/looks/LookProvider';
import { HOST_AVATAR_MAX_PX, MEDIA_PHOTO_MAX_PX } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  DEFAULT_POPART_CHOICE,
  DEFAULT_POPART_STYLE,
  isPopArtChoice,
  makePopArtChoice,
  parsePopArtChoice,
  POP_ART_BUBBLE_MAX_CHARS,
  POP_ART_STYLES,
  type PhotoFilterChoice,
  type PopArtChoice,
  type PopArtStyleId,
} from '@/lib/photoFilterSession';

export interface PhotoFilterUploaderProps {
  /** 'media' = max 1600px landscape/original ratio; 'avatar' = max 800px square circular preview. */
  mode: 'media' | 'avatar';
  /** Current selected filter choice. */
  choice: PhotoFilterChoice;
  onChoiceChange: (choice: PhotoFilterChoice) => void;
  /** Generated local candidates (never uploaded until parent form saves). */
  candidates: FilteredPhotoCandidateSet | null;
  onCandidatesChange: (candidates: FilteredPhotoCandidateSet | null) => void;
  /** Mandatory "own photo" confirmation checkbox (must start false on every new upload). */
  ownPhotoConfirmed: boolean;
  onOwnPhotoConfirmedChange: (confirmed: boolean) => void;
  /** Optional Stripverhaal speech bubble text (max 10 chars, defaults to "HALLO!"). */
  bubbleText?: string;
  onBubbleTextChange?: (next: string) => void;
  /** Optional saved remote image URL when editing an existing item without a new upload yet. */
  existingImageUrl?: string | null;
  onClearExisting?: () => void;
  /** Optional 4-vak toggle shown only in avatar mode when Pop Art is active. */
  showPopArtGridToggle?: boolean;
  showPopArtGrid?: boolean;
  onShowPopArtGridChange?: (show: boolean) => void;
  /** Whether Pop Art filter tab is offered (default true; false for background photos). */
  allowPopArt?: boolean;
  /** Optional max dimension override in pixels (e.g. 1280 for background photos). */
  maxDimensionOverride?: number;
  disabled?: boolean;
  /** Custom data-testid for the file input (e.g. 'host-photo-input', 'post-photo-input', 'product-photo-input'). */
  inputTestId?: string;
  /** Optional validation hint rendered when parent blocks save due to unticked checkbox. */
  showOwnPhotoError?: boolean;
}

/**
 * Shared client-side photo uploader with filter choice:
 *   Geen filter · Cartoon (filter A+) · Pop art (2-step: 4 styles -> 5 color variants + Stripverhaal bubble)
 * and mandatory "own photo" confirmation (P07d + P07d2).
 *
 * Strictly lazy-loads `@/lib/photoFilterPipeline` (and MediaPipe Selfie Segmenter) only when
 * the owner picks a photo, keeping customer routes at 0 KB extra bundle weight.
 */
export function PhotoFilterUploader({
  mode,
  choice,
  onChoiceChange,
  candidates,
  onCandidatesChange,
  ownPhotoConfirmed,
  onOwnPhotoConfirmedChange,
  bubbleText,
  onBubbleTextChange,
  existingImageUrl,
  onClearExisting,
  showPopArtGridToggle = false,
  showPopArtGrid = false,
  onShowPopArtGridChange,
  allowPopArt = true,
  maxDimensionOverride,
  disabled = false,
  inputTestId = 'photo-input',
  showOwnPhotoError = false,
}: PhotoFilterUploaderProps) {
  const intl = useIntl();
  const { look, scheme, accentColor } = useLook();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [internalBubbleText, setInternalBubbleText] = useState<string>(() =>
    intl.formatMessage({ id: 'photo.popartBubbleDefault' }),
  );
  const lastPopArtChoiceRef = useRef<PopArtChoice>(
    isPopArtChoice(choice) ? choice : DEFAULT_POPART_CHOICE,
  );

  useEffect(() => {
    if (isPopArtChoice(choice)) {
      lastPopArtChoiceRef.current = choice;
    }
  }, [choice]);

  const effectiveBubbleText = bubbleText !== undefined ? bubbleText : internalBubbleText;
  const setEffectiveBubbleText = (next: string) => {
    const trimmed = next.slice(0, POP_ART_BUBBLE_MAX_CHARS);
    if (onBubbleTextChange) {
      onBubbleTextChange(trimmed);
    } else {
      setInternalBubbleText(trimmed);
    }
  };

  const parsedPopArt = allowPopArt ? parsePopArtChoice(choice) : null;
  const isPopArtActive = allowPopArt && parsedPopArt !== null;
  const activeStyle: PopArtStyleId = parsedPopArt?.style ?? DEFAULT_POPART_STYLE;
  const activeVariantIndex = parsedPopArt?.variantIndex ?? 0;
  const isAvatar = mode === 'avatar';

  const handleFileChange = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;

    setProcessing(true);
    setLocalError(null);
    // Reset own-photo confirmation on every newly picked file (must be actively ticked)
    onOwnPhotoConfirmedChange(false);

    try {
      // Dynamic import: keeps MediaPipe WASM + filter code out of customer bundles
      const { buildFilteredPhotoCandidates } = await import('@/lib/photoFilterPipeline');
      const built = await buildFilteredPhotoCandidates(file, {
        maxDimension: maxDimensionOverride ?? (isAvatar ? HOST_AVATAR_MAX_PX : MEDIA_PHOTO_MAX_PX),
        squareCrop: isAvatar,
        lookSlug: look.slug,
        scheme,
        accentHex: accentColor ?? look.accentDefault,
        lookBgHex: look.slug === 'cartoon' ? undefined : look.tokens.bg,
        initialBubbleText: effectiveBubbleText,
      });
      onCandidatesChange(built);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'INVALID_IMAGE_TYPE') {
        setLocalError(intl.formatMessage({ id: 'host.photoInvalidType' }));
      } else if (code === 'FILE_TOO_LARGE') {
        setLocalError(intl.formatMessage({ id: 'host.photoTooLarge' }));
      } else {
        setLocalError(intl.formatMessage({ id: 'errors.generic' }));
      }
    } finally {
      setProcessing(false);
      ev.target.value = '';
    }
  };

  const activePreviewUrl = candidates
    ? candidates.getDataUrlForChoice(choice, effectiveBubbleText)
    : existingImageUrl ?? null;

  const activePopArtVariants =
    candidates && isPopArtActive
      ? candidates.getPopArtVariants(activeStyle, effectiveBubbleText)
      : null;

  const popArtTabThumbUrl = candidates
    ? isPopArtActive
      ? candidates.getDataUrlForChoice(choice, effectiveBubbleText)
      : candidates.popArtStylePreviews[
          parsePopArtChoice(lastPopArtChoiceRef.current)?.style ?? DEFAULT_POPART_STYLE
        ]
    : '';

  return (
    <div className="primo-photo-uploader primo-stack" style={{ gap: 10 }}>
      <p
        className="primo-host-photo-tip"
        data-testid={inputTestId === 'host-photo-input' ? 'host-photo-tip' : undefined}
      >
        <FormattedMessage id="host.photoTip" />
      </p>

      <div className="primo-photo-upload-bar">
        <label className="primo-btn primo-btn-secondary primo-photo-upload-trigger">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="2" />
            <path d="M21 16l-5-5-9 9" />
          </svg>
          <span>
            <FormattedMessage id="photo.uploadButton" />
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="primo-sr-only"
            data-testid={inputTestId}
            disabled={disabled || processing}
            onChange={(ev) => void handleFileChange(ev)}
          />
        </label>
        <small className="primo-photo-upload-hint">
          <FormattedMessage id="photo.uploadHint" />
        </small>
      </div>

      {processing && (
        <p className="primo-photo-status" role="status" style={{ margin: 0, fontSize: 13 }}>
          <FormattedMessage id="photo.processing" />
        </p>
      )}

      {localError && (
        <div className="primo-banner primo-banner--err" role="alert">
          {localError}
        </div>
      )}

      {candidates && (
        <div className="primo-stack" style={{ gap: 10 }} data-testid="host-photo-compare">
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
            <FormattedMessage
              id={candidates.personDetected ? 'photo.personCutoutNote' : 'photo.fullFrameNote'}
            />
          </p>

          {/* Main 3 filter tabs: Geen filter | Cartoon (filter A+) | Pop art */}
          <div
            className="primo-photo-filter-tabs"
            role="group"
            aria-label={intl.formatMessage({ id: 'photo.filterHeading' })}
          >
            <button
              type="button"
              className={`primo-photo-choice${choice === 'plain' ? ' primo-photo-choice--active' : ''}`}
              data-testid="photo-filter-none"
              aria-pressed={choice === 'plain'}
              disabled={disabled}
              onClick={() => onChoiceChange('plain')}
            >
              <img
                src={candidates.originalDataUrl}
                alt={intl.formatMessage({ id: 'photo.filterNone' })}
                className={`primo-photo-choice-img${isAvatar ? ' primo-photo-choice-img--round' : ''}`}
                data-testid={isAvatar ? 'host-photo-preview-original' : undefined}
              />
              <strong>
                <FormattedMessage id="photo.filterNone" />
              </strong>
            </button>

            <button
              type="button"
              className={`primo-photo-choice${choice === 'cartoon' ? ' primo-photo-choice--active' : ''}`}
              data-testid="photo-filter-cartoon"
              aria-pressed={choice === 'cartoon'}
              disabled={disabled}
              onClick={() => onChoiceChange('cartoon')}
            >
              <img
                src={candidates.cartoonDataUrl}
                alt={intl.formatMessage({ id: 'photo.filterCartoon' })}
                className={`primo-photo-choice-img${isAvatar ? ' primo-photo-choice-img--round' : ''}`}
                data-testid={isAvatar ? 'host-photo-preview-cartoon' : undefined}
              />
              <strong>
                <FormattedMessage id="photo.filterCartoon" />
              </strong>
            </button>

            {allowPopArt && (
              <button
                type="button"
                className={`primo-photo-choice${isPopArtActive ? ' primo-photo-choice--active' : ''}`}
                data-testid="photo-filter-popart"
                aria-pressed={isPopArtActive}
                disabled={disabled}
                onClick={() => {
                  if (!isPopArtActive) {
                    onChoiceChange(lastPopArtChoiceRef.current);
                  }
                }}
              >
                <img
                  src={popArtTabThumbUrl}
                  alt={intl.formatMessage({ id: 'photo.filterPopart' })}
                  className={`primo-photo-choice-img${isAvatar ? ' primo-photo-choice-img--round' : ''}`}
                />
                <strong>
                  <FormattedMessage id="photo.filterPopart" />
                </strong>
              </button>
            )}
          </div>

          {/* Pop art 2-step selector: 1) Style (4 buttons) -> 2) Color (4 fixed + Look) */}
          {isPopArtActive && activePopArtVariants && (
            <div className="primo-popart-panel primo-stack" style={{ gap: 10 }}>
              {/* Step 1: Style picker */}
              <div className="primo-stack" style={{ gap: 6 }}>
                <span className="primo-popart-step-label">
                  <FormattedMessage id="photo.popartStepStyle" />
                </span>
                <div
                  className="primo-popart-styles"
                  role="group"
                  aria-label={intl.formatMessage({ id: 'photo.popartStepStyle' })}
                >
                  {POP_ART_STYLES.map((styleId) => {
                    const selected = activeStyle === styleId;
                    return (
                      <button
                        key={styleId}
                        type="button"
                        className={`primo-popart-style-btn${selected ? ' primo-popart-style-btn--active' : ''}`}
                        data-testid={`photo-popart-style-${styleId}`}
                        aria-pressed={selected}
                        disabled={disabled}
                        onClick={() => onChoiceChange(makePopArtChoice(styleId, activeVariantIndex))}
                      >
                        <img
                          src={candidates.popArtStylePreviews[styleId]}
                          alt={intl.formatMessage({ id: `photo.popartStyle.${styleId}` })}
                          className={`primo-popart-style-img${isAvatar ? ' primo-popart-style-img--round' : ''}`}
                        />
                        <span className="primo-popart-style-lbl">
                          <FormattedMessage id={`photo.popartStyle.${styleId}`} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Stripverhaal speech bubble input */}
              {activeStyle === 'stripverhaal' && (
                <label className="primo-field primo-popart-bubble-field">
                  <span className="primo-popart-bubble-head">
                    <strong>
                      <FormattedMessage id="photo.popartBubbleLabel" />
                    </strong>
                    <small className="primo-popart-bubble-count">
                      {effectiveBubbleText.length}/{POP_ART_BUBBLE_MAX_CHARS}
                    </small>
                  </span>
                  <input
                    type="text"
                    className="primo-input"
                    data-testid="photo-popart-bubble-input"
                    maxLength={POP_ART_BUBBLE_MAX_CHARS}
                    value={effectiveBubbleText}
                    placeholder={intl.formatMessage({ id: 'photo.popartBubblePlaceholder' })}
                    disabled={disabled}
                    onChange={(ev) => setEffectiveBubbleText(ev.target.value)}
                  />
                  <small className="primo-photo-upload-hint">
                    <FormattedMessage id="photo.popartBubbleHint" />
                  </small>
                </label>
              )}

              {/* Step 2: Color variants for the chosen style (4 fixed + 1 Look variant) */}
              <div className="primo-stack" style={{ gap: 6 }}>
                <span className="primo-popart-step-label">
                  <FormattedMessage id="photo.popartStepColor" />
                </span>
                <div
                  className="primo-popart-variants"
                  role="group"
                  aria-label={intl.formatMessage({ id: 'photo.popartStepColor' })}
                >
                  {activePopArtVariants.map((variant) => (
                    <button
                      key={variant.choice}
                      type="button"
                      className={`primo-popart-tile${choice === variant.choice ? ' primo-popart-tile--active' : ''}`}
                      data-testid={`photo-popart-variant-${variant.variantIndex}`}
                      aria-pressed={choice === variant.choice}
                      disabled={disabled}
                      onClick={() => onChoiceChange(variant.choice)}
                    >
                      <img
                        src={variant.dataUrl}
                        alt={intl.formatMessage({ id: variant.palette.labelKey })}
                        className={`primo-popart-tile-img${isAvatar ? ' primo-popart-tile-img--round' : ''}`}
                      />
                      <span className="primo-popart-tile-lbl">
                        <FormattedMessage id={variant.palette.labelKey} />
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {showPopArtGridToggle && onShowPopArtGridChange && (
                <label className="primo-checkbox-row" style={{ marginTop: 2 }}>
                  <input
                    type="checkbox"
                    checked={showPopArtGrid}
                    data-testid="host-photo-popart-grid-toggle"
                    disabled={disabled}
                    onChange={(ev) => onShowPopArtGridChange(ev.target.checked)}
                  />
                  <span>
                    <FormattedMessage id="host.popartShowGrid" />
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Chosen result preview (for media items where there is no HostCard preview above) */}
          {!isAvatar && activePreviewUrl && (
            <div className="primo-photo-selected-preview">
              <img src={activePreviewUrl} alt="" className="primo-photo-selected-preview-img" />
            </div>
          )}

          {/* Mandatory "own photo" confirmation checkbox */}
          <label className="primo-checkbox-row primo-own-photo-check">
            <input
              type="checkbox"
              checked={ownPhotoConfirmed}
              data-testid="photo-own-confirm"
              disabled={disabled}
              onChange={(ev) => onOwnPhotoConfirmedChange(ev.target.checked)}
            />
            <span>
              <FormattedMessage id="photo.ownPhotoConfirm" />
            </span>
          </label>
          {showOwnPhotoError && !ownPhotoConfirmed && (
            <div className="primo-banner primo-banner--err" role="alert">
              <FormattedMessage id="photo.ownPhotoRequired" />
            </div>
          )}

          <div>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              style={{ minHeight: 36, fontSize: 13 }}
              disabled={disabled}
              onClick={() => {
                onCandidatesChange(null);
                onOwnPhotoConfirmedChange(false);
              }}
            >
              <FormattedMessage id="photo.removePhoto" />
            </button>
          </div>
        </div>
      )}

      {/* Existing saved photo (when editing or before picking a replacement) */}
      {!candidates && existingImageUrl && (
        <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
          <img
            src={existingImageUrl}
            alt=""
            style={{
              width: 68,
              height: 68,
              borderRadius: isAvatar ? '50%' : '10px',
              objectFit: 'cover',
              border: '2px solid var(--p-line)',
            }}
          />
          {onClearExisting && (
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              style={{ minHeight: 38, fontSize: 13 }}
              disabled={disabled}
              onClick={onClearExisting}
            >
              <FormattedMessage id={isAvatar ? 'host.photoRemove' : 'photo.removePhoto'} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
