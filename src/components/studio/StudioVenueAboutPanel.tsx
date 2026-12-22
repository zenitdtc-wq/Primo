import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { useLook } from '@/components/looks/LookProvider';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import { type PhotoFilterChoice } from '@/lib/photoFilterSession';
import {
  BANNER_STICKER_MAX_CHARS,
  FEATURES_MAX_COUNT,
  GALLERY_CAPTION_MAX_CHARS,
  GALLERY_MAX_PHOTOS,
  getFeatureMessageId,
  getSectorFeaturePresets,
  isValidBannerSticker,
  sanitizeVenueFeatureKeys,
  type VenueFeatureKey,
  type VenueGalleryPhotoRow,
} from '@/lib/venueAbout';

export interface StudioVenueAboutPanelProps {
  venueId: string;
  categorySlug?: string | null;
  businessType?: string | null;
  initialBannerSticker?: string | null;
  initialFeatures?: readonly string[] | null;
  canEdit: boolean;
  onSaved: () => Promise<void> | void;
}

export function StudioVenueAboutPanel({
  venueId,
  categorySlug = null,
  businessType = null,
  initialBannerSticker = '',
  initialFeatures = [],
  canEdit,
  onSaved,
}: StudioVenueAboutPanelProps) {
  const intl = useIntl();
  const { look } = useLook();
  const isCartoon = look.slug === 'cartoon';

  const [bannerSticker, setBannerSticker] = useState((initialBannerSticker ?? '').trim());
  const [selectedFeatures, setSelectedFeatures] = useState<VenueFeatureKey[]>(() =>
    sanitizeVenueFeatureKeys(initialFeatures),
  );
  const [savingAbout, setSavingAbout] = useState(false);
  const [aboutFeedback, setAboutFeedback] = useState<string | null>(null);
  const [aboutError, setAboutError] = useState<string | null>(null);

  // Gallery state
  const [photos, setPhotos] = useState<VenueGalleryPhotoRow[]>([]);
  const [captionDrafts, setCaptionDrafts] = useState<Record<string, string>>({});
  const [loadingGallery, setLoadingGallery] = useState(true);
  const [galleryFeedback, setGalleryFeedback] = useState<string | null>(null);
  const [galleryError, setGalleryError] = useState<string | null>(null);
  const [galleryBusy, setGalleryBusy] = useState(false);

  // New photo upload state (reuses P07d/P07d2 PhotoFilterUploader)
  const [filterChoice, setFilterChoice] = useState<PhotoFilterChoice>('plain');
  const [candidates, setCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [bubbleText, setBubbleText] = useState(() =>
    intl.formatMessage({ id: 'photo.popartBubbleDefault' }),
  );
  const [newCaption, setNewCaption] = useState('');
  const [hasPeople, setHasPeople] = useState(false);
  const [peopleConsent, setPeopleConsent] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    setBannerSticker((initialBannerSticker ?? '').trim());
  }, [initialBannerSticker]);

  useEffect(() => {
    setSelectedFeatures(sanitizeVenueFeatureKeys(initialFeatures));
  }, [initialFeatures]);

  const loadGallery = useCallback(async () => {
    setLoadingGallery(true);
    const { data, error } = await supabase
      .from('venue_gallery_photos')
      .select(
        'id, venue_id, image_url, storage_path, caption, sort_order, has_people, people_consent_confirmed, created_at',
      )
      .eq('venue_id', venueId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(GALLERY_MAX_PHOTOS);

    if (!error && Array.isArray(data)) {
      const rows = data as VenueGalleryPhotoRow[];
      setPhotos(rows);
      const drafts: Record<string, string> = {};
      for (const r of rows) {
        drafts[r.id] = r.caption;
      }
      setCaptionDrafts(drafts);
    }
    setLoadingGallery(false);
  }, [venueId]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  const sectorPresets = getSectorFeaturePresets(categorySlug, businessType);
  const visibleFeatureKeys: VenueFeatureKey[] = Array.from(
    new Set<VenueFeatureKey>([...sectorPresets, ...selectedFeatures]),
  );

  const toggleFeature = (key: VenueFeatureKey) => {
    if (!canEdit) return;
    setAboutError(null);
    setAboutFeedback(null);
    setSelectedFeatures((prev) => {
      if (prev.includes(key)) {
        return prev.filter((k) => k !== key);
      }
      if (prev.length >= FEATURES_MAX_COUNT) {
        setAboutError(intl.formatMessage({ id: 'studioAbout.featuresMaxReached' }));
        return prev;
      }
      return [...prev, key];
    });
  };

  const handleSaveAbout = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!canEdit || savingAbout) return;
    setAboutError(null);
    setAboutFeedback(null);

    if (!isValidBannerSticker(bannerSticker)) {
      setAboutError(intl.formatMessage({ id: 'studioAbout.stickerInvalidUrl' }));
      return;
    }

    setSavingAbout(true);
    const { error } = await supabase.rpc('update_venue_about', {
      p_venue_id: venueId,
      p_banner_sticker: bannerSticker.trim(),
      p_features: selectedFeatures,
    });
    setSavingAbout(false);

    if (error) {
      setAboutError(error.message);
      return;
    }

    setAboutFeedback(intl.formatMessage({ id: 'studioAbout.saved' }));
    await onSaved();
  };

  const handleAddPhoto = async () => {
    if (!canEdit || galleryBusy || !candidates) return;
    setGalleryError(null);
    setGalleryFeedback(null);

    if (photos.length >= GALLERY_MAX_PHOTOS) {
      setGalleryError(intl.formatMessage({ id: 'studioAbout.galleryMaxReached' }));
      return;
    }

    if (!ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      return;
    }

    if (hasPeople && !peopleConsent) {
      setGalleryError(intl.formatMessage({ id: 'studioAbout.galleryPeopleConsentRequired' }));
      return;
    }

    setGalleryBusy(true);
    try {
      const blob = await candidates.getBlobForChoice(filterChoice, bubbleText);
      const imageUrl = await uploadProcessedVenuePhoto(supabase, venueId, 'gallery', blob);

      const { error } = await supabase.rpc('add_venue_gallery_photo', {
        p_venue_id: venueId,
        p_image_url: imageUrl,
        p_caption: newCaption.trim().slice(0, GALLERY_CAPTION_MAX_CHARS),
        p_has_people: hasPeople,
        p_people_consent_confirmed: hasPeople ? peopleConsent : false,
      });

      if (error) {
        setGalleryError(error.message);
        return;
      }

      setCandidates(null);
      setOwnPhotoConfirmed(false);
      setShowOwnPhotoError(false);
      setNewCaption('');
      setHasPeople(false);
      setPeopleConsent(false);
      setGalleryFeedback(intl.formatMessage({ id: 'studioAbout.galleryAdded' }));
      await loadGallery();
      await onSaved();
    } catch (err) {
      setGalleryError(err instanceof Error ? err.message : intl.formatMessage({ id: 'errors.generic' }));
    } finally {
      setGalleryBusy(false);
    }
  };

  const handleSaveCaption = async (photoId: string) => {
    if (!canEdit || galleryBusy) return;
    setGalleryError(null);
    setGalleryFeedback(null);
    setGalleryBusy(true);
    const { error } = await supabase.rpc('update_venue_gallery_photo', {
      p_photo_id: photoId,
      p_caption: (captionDrafts[photoId] ?? '').trim().slice(0, GALLERY_CAPTION_MAX_CHARS),
    });
    setGalleryBusy(false);
    if (error) {
      setGalleryError(error.message);
      return;
    }
    setGalleryFeedback(intl.formatMessage({ id: 'studioAbout.galleryUpdated' }));
    await loadGallery();
  };

  const handleReorder = async (fromIdx: number, toIdx: number) => {
    if (!canEdit || galleryBusy || toIdx < 0 || toIdx >= photos.length || fromIdx === toIdx) return;
    const next = [...photos];
    const [moved] = next.splice(fromIdx, 1);
    if (!moved) return;
    next.splice(toIdx, 0, moved);
    setPhotos(next);

    setGalleryError(null);
    setGalleryFeedback(null);
    setGalleryBusy(true);
    const { error } = await supabase.rpc('reorder_venue_gallery_photos', {
      p_venue_id: venueId,
      p_photo_ids: next.map((p) => p.id),
    });
    setGalleryBusy(false);
    if (error) {
      setGalleryError(error.message);
      await loadGallery();
      return;
    }
    setGalleryFeedback(intl.formatMessage({ id: 'studioAbout.galleryReordered' }));
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (!canEdit || galleryBusy) return;
    setGalleryError(null);
    setGalleryFeedback(null);
    setGalleryBusy(true);
    const { data: deletedStoragePath, error } = await supabase.rpc('delete_venue_gallery_photo', {
      p_photo_id: photoId,
    });
    if (error) {
      setGalleryBusy(false);
      setGalleryError(error.message);
      return;
    }
    if (typeof deletedStoragePath === 'string' && deletedStoragePath.trim().length > 0) {
      await supabase.storage.from('venue-media').remove([deletedStoragePath]);
    }
    setGalleryBusy(false);
    setGalleryFeedback(intl.formatMessage({ id: 'studioAbout.galleryDeleted' }));
    await loadGallery();
    await onSaved();
  };

  return (
    <section
      className="primo-demo-card"
      id="studio-about-section"
      data-testid="studio-about-panel"
    >
      <h2 className="primo-demo-lbl">
        <FormattedMessage id="studioAbout.sectionTitle" />
      </h2>
      <div className="primo-demo-rib" aria-hidden="true">
        <DemoShardsSvg
          fill="var(--p-ribbon-1)"
          width={300}
          height={30}
          variant={isCartoon ? 'cartoon' : 'refined'}
        />
      </div>
      <div className="primo-demo-body primo-stack" style={{ gap: 16 }}>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
          <FormattedMessage id="studioAbout.sectionHint" />
        </p>

        {/* Sticker + Predefined Feature Keys form */}
        <form onSubmit={(ev) => void handleSaveAbout(ev)} className="primo-stack" style={{ gap: 12 }}>
          <div className="primo-field">
            <label htmlFor="studio-about-sticker">
              <FormattedMessage id="studioAbout.stickerLabel" />
            </label>
            <input
              id="studio-about-sticker"
              type="text"
              className="primo-input"
              data-testid="about-sticker-input"
              maxLength={BANNER_STICKER_MAX_CHARS}
              value={bannerSticker}
              disabled={!canEdit || savingAbout}
              onChange={(ev) => setBannerSticker(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'studioAbout.stickerPlaceholder' })}
            />
          </div>

          <div className="primo-stack" style={{ gap: 6 }}>
            <strong style={{ fontSize: 14 }}>
              <FormattedMessage id="studioAbout.featuresTitle" /> ({selectedFeatures.length}/
              {FEATURES_MAX_COUNT})
            </strong>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
              <FormattedMessage id="studioAbout.featuresHint" />
            </p>
            <div className="primo-about-chips">
              {visibleFeatureKeys.map((key) => {
                const active = selectedFeatures.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    className="primo-studio-feature-chip"
                    data-testid={`about-feature-toggle-${key}`}
                    aria-pressed={active}
                    disabled={!canEdit || savingAbout}
                    onClick={() => toggleFeature(key)}
                  >
                    <FormattedMessage id={getFeatureMessageId(key)} />
                  </button>
                );
              })}
            </div>
          </div>

          {aboutError && (
            <div className="primo-banner primo-banner--err" role="alert">
              {aboutError}
            </div>
          )}
          {aboutFeedback && (
            <div className="primo-banner primo-banner--ok" role="status">
              {aboutFeedback}
            </div>
          )}

          {canEdit && (
            <div className="primo-studio-sticky-submit">
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="about-save-btn"
                disabled={savingAbout}
                style={{ width: '100%' }}
              >
                <FormattedMessage id="studioAbout.saveCta" />
              </button>
            </div>
          )}
        </form>

        {/* Cross-sector Photo Gallery manager */}
        <div
          id="studio-gallery-section"
          className="primo-stack"
          style={{ gap: 10, paddingTop: 12, borderTop: '1px solid var(--p-line)' }}
        >
          <strong style={{ fontSize: 14 }}>
            <FormattedMessage id="studioAbout.galleryTitle" /> ({photos.length}/{GALLERY_MAX_PHOTOS})
          </strong>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
            <FormattedMessage id="studioAbout.galleryHint" />
          </p>

          {canEdit && photos.length < GALLERY_MAX_PHOTOS && (
            <div className="primo-stack" style={{ gap: 10 }}>
              <PhotoFilterUploader
                mode="media"
                choice={filterChoice}
                onChoiceChange={setFilterChoice}
                candidates={candidates}
                onCandidatesChange={setCandidates}
                ownPhotoConfirmed={ownPhotoConfirmed}
                onOwnPhotoConfirmedChange={(val) => {
                  setOwnPhotoConfirmed(val);
                  if (val) setShowOwnPhotoError(false);
                }}
                bubbleText={bubbleText}
                onBubbleTextChange={setBubbleText}
                disabled={galleryBusy}
                inputTestId="gallery-photo-input"
                showOwnPhotoError={showOwnPhotoError}
              />

              {candidates && (
                <div className="primo-stack" style={{ gap: 8 }}>
                  <div className="primo-field">
                    <label htmlFor="studio-gallery-caption">
                      <FormattedMessage id="studioAbout.galleryCaptionLabel" />
                    </label>
                    <input
                      id="studio-gallery-caption"
                      type="text"
                      className="primo-input"
                      data-testid="gallery-caption-input"
                      maxLength={GALLERY_CAPTION_MAX_CHARS}
                      value={newCaption}
                      disabled={galleryBusy}
                      onChange={(ev) => setNewCaption(ev.target.value)}
                      placeholder={intl.formatMessage({
                        id: 'studioAbout.galleryCaptionPlaceholder',
                      })}
                    />
                  </div>

                  <label className="primo-row" style={{ gap: 8, alignItems: 'center', fontSize: 13 }}>
                    <input
                      type="checkbox"
                      data-testid="gallery-has-people"
                      checked={hasPeople}
                      disabled={galleryBusy}
                      onChange={(ev) => {
                        setHasPeople(ev.target.checked);
                        if (!ev.target.checked) setPeopleConsent(false);
                      }}
                    />
                    <span>
                      <FormattedMessage id="studioAbout.galleryHasPeople" />
                    </span>
                  </label>

                  {hasPeople && (
                    <label
                      className="primo-row"
                      style={{ gap: 8, alignItems: 'center', fontSize: 13, paddingLeft: 18 }}
                    >
                      <input
                        type="checkbox"
                        data-testid="gallery-people-consent"
                        checked={peopleConsent}
                        disabled={galleryBusy}
                        onChange={(ev) => setPeopleConsent(ev.target.checked)}
                      />
                      <span>
                        <FormattedMessage id="studioAbout.galleryPeopleConsent" />
                      </span>
                    </label>
                  )}

                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="gallery-add-btn"
                    disabled={galleryBusy || (hasPeople && !peopleConsent)}
                    onClick={() => void handleAddPhoto()}
                  >
                    <FormattedMessage id="studioAbout.galleryAddCta" />
                  </button>
                </div>
              )}
            </div>
          )}

          {photos.length >= GALLERY_MAX_PHOTOS && (
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--p-muted)' }}>
              <FormattedMessage id="studioAbout.galleryMaxReached" />
            </p>
          )}

          {galleryError && (
            <div className="primo-banner primo-banner--err" role="alert">
              {galleryError}
            </div>
          )}
          {galleryFeedback && (
            <div className="primo-banner primo-banner--ok" role="status">
              {galleryFeedback}
            </div>
          )}

          {!loadingGallery && photos.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--p-muted)' }}>
              <FormattedMessage id="studioAbout.galleryEmpty" />
            </p>
          ) : (
            <div className="primo-stack" style={{ gap: 8 }}>
              {photos.map((photo, idx) => (
                <div
                  key={photo.id}
                  className="primo-studio-gallery-item"
                  draggable={canEdit}
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(ev) => {
                    if (canEdit) ev.preventDefault();
                  }}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== idx) {
                      void handleReorder(dragIndex, idx);
                    }
                    setDragIndex(null);
                  }}
                >
                  <img
                    src={photo.image_url}
                    alt={photo.caption || ''}
                    className="primo-studio-gallery-thumb"
                  />
                  <div className="primo-stack" style={{ flex: 1, gap: 6, minWidth: 0 }}>
                    <div className="primo-row" style={{ gap: 6 }}>
                      <input
                        type="text"
                        className="primo-input"
                        maxLength={GALLERY_CAPTION_MAX_CHARS}
                        value={captionDrafts[photo.id] ?? ''}
                        disabled={!canEdit || galleryBusy}
                        onChange={(ev) =>
                          setCaptionDrafts((prev) => ({ ...prev, [photo.id]: ev.target.value }))
                        }
                        placeholder={intl.formatMessage({
                          id: 'studioAbout.galleryCaptionPlaceholder',
                        })}
                        style={{ flex: 1, minWidth: 0 }}
                      />
                      {canEdit && (
                        <button
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          disabled={galleryBusy}
                          onClick={() => void handleSaveCaption(photo.id)}
                        >
                          <FormattedMessage id="studioAbout.gallerySaveCaption" />
                        </button>
                      )}
                    </div>
                    {canEdit && (
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          disabled={galleryBusy || idx === 0}
                          onClick={() => void handleReorder(idx, idx - 1)}
                        >
                          ← <FormattedMessage id="studioAbout.galleryMoveLeft" />
                        </button>
                        <button
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          disabled={galleryBusy || idx === photos.length - 1}
                          onClick={() => void handleReorder(idx, idx + 1)}
                        >
                          <FormattedMessage id="studioAbout.galleryMoveRight" /> →
                        </button>
                        <button
                          type="button"
                          className="primo-btn primo-btn-secondary"
                          disabled={galleryBusy}
                          onClick={() => void handleDeletePhoto(photo.id)}
                        >
                          <FormattedMessage id="studioAbout.galleryDelete" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
