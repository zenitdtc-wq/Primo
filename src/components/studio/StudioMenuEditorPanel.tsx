import { useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { type AgeRestriction, type ProductRow } from '@/lib/bookingCore';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  DEFAULT_POP_ART_BUBBLE_TEXT,
  type PhotoFilterChoice,
} from '@/lib/photoFilterSession';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { FocalPointPicker } from '@/components/studio/FocalPointPicker';
import { ResponsiveImage } from '@/components/ResponsiveImage';

interface StudioMenuEditorPanelProps {
  venueId: string;
  products: ProductRow[];
  onReload: () => Promise<void>;
}

export function StudioMenuEditorPanel({
  venueId,
  products,
  onReload,
}: StudioMenuEditorPanelProps) {
  const intl = useIntl();

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newPriceEur, setNewPriceEur] = useState('4.50');
  const [newAllergens, setNewAllergens] = useState('');
  const [newAge, setNewAge] = useState<AgeRestriction>('none');
  const [newImageUrl, setNewImageUrl] = useState<string | null>(null);
  const [photoCandidates, setPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [photoChoice, setPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [photoBubbleText, setPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [newFocalX, setNewFocalX] = useState(0.5);
  const [newFocalY, setNewFocalY] = useState(0.5);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleAddProduct = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);

    if (photoCandidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setError(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSaving(true);
    setShowOwnPhotoError(false);

    let uploadedImageUrl = newImageUrl;
    if (photoCandidates) {
      try {
        uploadedImageUrl = await uploadProcessedVenuePhoto(
          supabase,
          venueId,
          'product',
          await photoCandidates.getBlobForChoice(photoChoice, photoBubbleText),
        );
      } catch {
        setSaving(false);
        setError(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const cents = Math.max(0, Math.round(Number(newPriceEur.replace(',', '.')) * 100));
    const allergens = newAllergens
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const { error: err } = await supabase.rpc('save_product', {
      p_venue_id: venueId,
      p_name: newName,
      p_description: newDesc,
      p_image_url: uploadedImageUrl,
      p_category: newCategory,
      p_base_price_cents: Number.isFinite(cents) ? cents : 0,
      p_allergens: allergens,
      p_age_restricted: newAge,
      p_active: true,
      p_focal_x: newFocalX,
      p_focal_y: newFocalY,
    });
    setSaving(false);

    if (err) {
      setError(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    setNewName('');
    setNewDesc('');
    setNewPriceEur('4.50');
    setNewAllergens('');
    setNewAge('none');
    setNewImageUrl(null);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setNewFocalX(0.5);
    setNewFocalY(0.5);
    await onReload();
  };

  const handleUpdatePrice = async (prod: ProductRow, priceStr: string) => {
    const parsed = Number(priceStr.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const nextCents = Math.round(parsed * 100);
    if (nextCents === prod.base_price_cents) return;

    await supabase.rpc('save_product', {
      p_venue_id: venueId,
      p_id: prod.id,
      p_name: prod.name,
      p_description: prod.description,
      p_category: prod.category,
      p_base_price_cents: nextCents,
      p_unit: prod.unit,
      p_stock_mode: prod.stock_mode,
      p_stock_qty: prod.stock_qty,
      p_allergens: prod.allergens,
      p_age_restricted: prod.age_restricted,
      p_active: prod.active,
      p_sort_order: prod.sort_order,
    });
    await onReload();
  };

  const handleRemove = async (productId: string) => {
    await supabase.rpc('remove_product', { p_product_id: productId });
    setPendingDeleteId(null);
    await onReload();
  };

  return (
    <section className="primo-card primo-card--calm primo-stack">
      <h1 className="primo-heading">
        <FormattedMessage id="catalog.title" />
      </h1>
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleAddProduct} className="primo-list-item primo-stack">
        <div className="primo-grid-2">
          <label className="primo-field">
            <FormattedMessage id="horeca.productName" />
            <input
              className="primo-input"
              data-testid="product-new-name"
              value={newName}
              onChange={(ev) => setNewName(ev.target.value)}
              required
            />
          </label>
          <label className="primo-field">
            <FormattedMessage id="horeca.productPriceEur" />
            <input
              type="text"
              inputMode="decimal"
              className="primo-input"
              data-testid="product-new-price"
              value={newPriceEur}
              onChange={(ev) => setNewPriceEur(ev.target.value)}
              required
            />
          </label>
        </div>

        <div className="primo-grid-2">
          <label className="primo-field">
            <FormattedMessage id="horeca.menuCategory" />
            <input
              className="primo-input"
              value={newCategory}
              onChange={(ev) => setNewCategory(ev.target.value)}
            />
          </label>
          <label className="primo-field">
            <FormattedMessage id="horeca.allergensHint" />
            <input
              className="primo-input"
              value={newAllergens}
              onChange={(ev) => setNewAllergens(ev.target.value)}
            />
          </label>
        </div>

        <label className="primo-field">
          <FormattedMessage id="horeca.productDescription" />
          <input
            className="primo-input"
            value={newDesc}
            onChange={(ev) => setNewDesc(ev.target.value)}
          />
        </label>

        {/* Belgian alcohol age selector (§9: default 18+ for alcohol, 16+ only for plain beer/wine) */}
        <label className="primo-field">
          <FormattedMessage id="horeca.ageHelp" />
          <select
            className="primo-select"
            value={newAge}
            onChange={(ev) => setNewAge(ev.target.value as AgeRestriction)}
          >
            <option value="none">{intl.formatMessage({ id: 'horeca.ageNone' })}</option>
            <option value="18">{intl.formatMessage({ id: 'horeca.age18Option' })}</option>
            <option value="16">{intl.formatMessage({ id: 'horeca.age16Option' })}</option>
          </select>
        </label>

        <div className="primo-stack" style={{ gap: 8 }}>
          <span className="primo-label" style={{ fontSize: 13.5, fontWeight: 700 }}>
            <FormattedMessage id="focal.productPhoto" />
          </span>
          <PhotoFilterUploader
            mode="media"
            choice={photoChoice}
            onChoiceChange={setPhotoChoice}
            candidates={photoCandidates}
            onCandidatesChange={(next) => {
              setPhotoCandidates(next);
              setShowOwnPhotoError(false);
              if (next) {
                setNewFocalX(0.5);
                setNewFocalY(0.5);
              }
            }}
            ownPhotoConfirmed={ownPhotoConfirmed}
            onOwnPhotoConfirmedChange={(ok) => {
              setOwnPhotoConfirmed(ok);
              if (ok) setShowOwnPhotoError(false);
            }}
            bubbleText={photoBubbleText}
            onBubbleTextChange={setPhotoBubbleText}
            existingImageUrl={newImageUrl}
            onClearExisting={() => setNewImageUrl(null)}
            disabled={saving}
            inputTestId="product-photo-input"
            showOwnPhotoError={showOwnPhotoError}
          />
        </div>

        {(photoCandidates
          ? photoCandidates.getDataUrlForChoice(photoChoice, photoBubbleText)
          : newImageUrl) && (
          <FocalPointPicker
            imageUrl={
              photoCandidates
                ? photoCandidates.getDataUrlForChoice(photoChoice, photoBubbleText)
                : newImageUrl!
            }
            focalX={newFocalX}
            focalY={newFocalY}
            onChange={(x, y) => {
              setNewFocalX(x);
              setNewFocalY(y);
            }}
            aspectRatio="1 / 1"
            testId="product-focal-picker"
          />
        )}

        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="product-add"
          disabled={saving}
        >
          <FormattedMessage id="catalog.add" />
        </button>
      </form>

      <ul className="primo-list">
        {products.map((prod) => (
          <li
            key={prod.id}
            className="primo-list-item primo-row"
            data-testid="product-row"
            style={{ justifyContent: 'space-between' }}
          >
            <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
              {prod.image_url && (
                <div className="primo-product-thumb">
                  <ResponsiveImage
                    src={prod.image_url}
                    alt={prod.name}
                    slot="product"
                    focalX={prod.focal_x}
                    focalY={prod.focal_y}
                  />
                </div>
              )}
              <div className="primo-stack" style={{ gap: 4 }}>
                <div className="primo-row" style={{ gap: 6 }}>
                  <strong>{prod.name}</strong>
                  {prod.category && <span className="primo-badge">{prod.category}</span>}
                  {prod.age_restricted !== 'none' && (
                    <span className="primo-badge primo-badge--warn">{prod.age_restricted}+</span>
                  )}
                </div>
                {prod.allergens.length > 0 && (
                  <span style={{ fontSize: 12 }}>
                    <FormattedMessage id="shop.allergens" />: {prod.allergens.join(', ')}
                  </span>
                )}
              </div>
            </div>

            <div className="primo-row">
              <input
                type="text"
                inputMode="decimal"
                className="primo-input"
                style={{ width: 92 }}
                data-testid="product-price"
                aria-label={`${prod.name} €`}
                defaultValue={(prod.base_price_cents / 100).toFixed(2)}
                onBlur={(ev) => void handleUpdatePrice(prod, ev.target.value)}
              />
              {pendingDeleteId === prod.id ? (
                <button
                  type="button"
                  className="primo-btn primo-btn-danger"
                  data-testid="confirm-yes"
                  onClick={() => void handleRemove(prod.id)}
                >
                  <FormattedMessage id="horeca.confirmRemove" />
                </button>
              ) : (
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="product-remove"
                  onClick={() => setPendingDeleteId(prod.id)}
                >
                  <FormattedMessage id="common.delete" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
