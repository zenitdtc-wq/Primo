import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { formatNumericInputError, parseStrictInt } from '@/lib/numericInput';
import { useLocale } from '@/i18n/LocaleProvider';
import {
  formatPriceCents,
  mapBookingErrorToI18nKey,
  type AgeRestriction,
  type BundleRow,
  type ProductRow,
  type ProductVariantRow,
} from '@/lib/bookingCore';
import {
  FALLBACK_EU_HEALTH_CLAIMS,
  findForbiddenSupplementWords,
  isProductLowStock,
  resolveEuHealthClaimText,
  type EuHealthClaimRow,
  type ProductKind,
  type ProductUnit,
} from '@/lib/shopCore';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import {
  DEFAULT_POP_ART_BUBBLE_TEXT,
  type PhotoFilterChoice,
} from '@/lib/photoFilterSession';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { FocalPointPicker } from '@/components/studio/FocalPointPicker';
import { ResponsiveImage } from '@/components/ResponsiveImage';

interface StudioShopCatalogPanelProps {
  venueId: string;
  products: ProductRow[];
  variants: ProductVariantRow[];
  bundles: BundleRow[];
  euClaims: EuHealthClaimRow[];
  /** Config-driven product kinds from category metadata (e.g. algemene-winkel -> verzorging/voeding/supplement) */
  supportedProductKinds: ReadonlyArray<ProductKind>;
  canSeedAlgemeneWinkelDemo?: boolean;
  onReload: () => Promise<void>;
}

interface BundleLineDraft {
  productId: string;
  variantId: string;
  quantity: string;
  touched?: boolean;
}

export function StudioShopCatalogPanel({
  venueId,
  products,
  variants,
  bundles,
  euClaims,
  supportedProductKinds,
  canSeedAlgemeneWinkelDemo = false,
  onReload,
}: StudioShopCatalogPanelProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const claimsList = euClaims.length > 0 ? euClaims : FALLBACK_EU_HEALTH_CLAIMS;
  const showProductKinds = supportedProductKinds.length > 0;

  // Product editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [category, setCategory] = useState('');
  const [priceEur, setPriceEur] = useState('9.50');
  const [unit, setUnit] = useState<ProductUnit>('piece');
  const [minQty, setMinQty] = useState('1');
  const [qtyStep, setQtyStep] = useState('1');
  const [stockMode, setStockMode] = useState<'none' | 'tracked'>('tracked');
  const [stockQty, setStockQty] = useState('10');
  const [lowStockThreshold, setLowStockThreshold] = useState('3');
  const [madeToOrder, setMadeToOrder] = useState(false);
  const [leadTimeDays, setLeadTimeDays] = useState('2');
  const [allergens, setAllergens] = useState('');
  const [ageRestricted, setAgeRestricted] = useState<AgeRestriction>('none');
  const [productKind, setProductKind] = useState<ProductKind>(
    showProductKinds ? (supportedProductKinds[0] ?? 'general') : 'general',
  );
  const [supplementClaimCode, setSupplementClaimCode] = useState('');
  const [featured, setFeatured] = useState(false);
  const [allowPrerequest, setAllowPrerequest] = useState(true);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [photoCandidates, setPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [photoChoice, setPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [photoBubbleText, setPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [focalX, setFocalX] = useState(0.5);
  const [focalY, setFocalY] = useState(0.5);
  const [saving, setSaving] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);

  // Variant editor state (expanded per product)
  const [openVariantsFor, setOpenVariantsFor] = useState<string | null>(null);
  const [varName, setVarName] = useState('');
  const [varDeltaEur, setVarDeltaEur] = useState('0');
  const [varStock, setVarStock] = useState('5');

  // Bundle builder state
  const [bundleName, setBundleName] = useState('');
  const [bundleDesc, setBundleDesc] = useState('');
  const [bundlePriceEur, setBundlePriceEur] = useState('24.90');
  const [bundleLines, setBundleLines] = useState<BundleLineDraft[]>([]);
  const [bundleSubmitted, setBundleSubmitted] = useState(false);
  const [savingBundle, setSavingBundle] = useState(false);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const forbiddenWords = useMemo(() => {
    if (productKind !== 'supplement') return [];
    return findForbiddenSupplementWords(`${name} ${desc}`);
  }, [productKind, name, desc]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.active && isProductLowStock(p, variants)),
    [products, variants],
  );

  const featuredCount = useMemo(
    () => products.filter((p) => p.active && p.featured).length,
    [products],
  );

  const resetProductForm = () => {
    setEditingId(null);
    setName('');
    setDesc('');
    setCategory('');
    setPriceEur('9.50');
    setUnit('piece');
    setMinQty('1');
    setQtyStep('1');
    setStockMode('tracked');
    setStockQty('10');
    setLowStockThreshold('3');
    setMadeToOrder(false);
    setLeadTimeDays('2');
    setAllergens('');
    setAgeRestricted('none');
    setProductKind(showProductKinds ? (supportedProductKinds[0] ?? 'general') : 'general');
    setSupplementClaimCode('');
    setFeatured(false);
    setAllowPrerequest(true);
    setImageUrl(null);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setFocalX(0.5);
    setFocalY(0.5);
  };

  const loadProductForEdit = (p: ProductRow) => {
    setEditingId(p.id);
    setName(p.name);
    setDesc(p.description);
    setCategory(p.category);
    setPriceEur((p.base_price_cents / 100).toFixed(2));
    setUnit(p.unit);
    setMinQty(String(p.min_order_qty ?? 1));
    setQtyStep(String(p.qty_step ?? 1));
    setStockMode(p.stock_mode);
    setStockQty(String(p.stock_qty));
    setLowStockThreshold(String(p.low_stock_threshold ?? 3));
    setMadeToOrder(Boolean(p.made_to_order));
    setLeadTimeDays(String(p.lead_time_days ?? 0));
    setAllergens((p.allergens ?? []).join(', '));
    setAgeRestricted(p.age_restricted);
    setProductKind(p.product_kind ?? 'general');
    setSupplementClaimCode(p.supplement_claim_code ?? '');
    setFeatured(Boolean(p.featured));
    setAllowPrerequest(Boolean(p.allow_prerequest));
    setImageUrl(p.image_url);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    setFocalX(p.focal_x ?? 0.5);
    setFocalY(p.focal_y ?? 0.5);
    setError(null);
    setFeedback(null);
  };

  const handleSaveProduct = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setFeedback(null);

    if (photoCandidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setError(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    if (productKind === 'supplement' && forbiddenWords.length > 0) {
      setError(
        intl.formatMessage(
          { id: 'shop.supplementForbiddenError' },
          { words: forbiddenWords.join(', ') },
        ),
      );
      return;
    }

    setSaving(true);
    setShowOwnPhotoError(false);

    let finalImageUrl = imageUrl;
    if (photoCandidates) {
      try {
        finalImageUrl = await uploadProcessedVenuePhoto(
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

    const cents = Math.max(0, Math.round(Number(priceEur.replace(',', '.')) * 100));
    const parsedMinQty = Math.max(0.001, Number(minQty.replace(',', '.')) || 1);
    const parsedStep = Math.max(0.001, Number(qtyStep.replace(',', '.')) || 1);
    const parsedStock = Math.max(0, Math.round(Number(stockQty) || 0));
    const parsedThreshold = Math.max(0, Math.round(Number(lowStockThreshold) || 0));
    const parsedLead = Math.max(0, Math.round(Number(leadTimeDays) || 0));
    const parsedAllergens = allergens
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const { error: err } = await supabase.rpc('save_product', {
      p_venue_id: venueId,
      p_id: editingId,
      p_name: name.trim(),
      p_description: desc.trim(),
      p_image_url: finalImageUrl,
      p_category: category.trim(),
      p_base_price_cents: Number.isFinite(cents) ? cents : 0,
      p_unit: unit,
      p_stock_mode: madeToOrder ? 'none' : stockMode,
      p_stock_qty: parsedStock,
      p_allergens: parsedAllergens,
      p_age_restricted: ageRestricted,
      p_allow_prerequest: allowPrerequest,
      p_active: true,
      p_sort_order: editingId
        ? (products.find((p) => p.id === editingId)?.sort_order ?? products.length + 1)
        : products.length + 1,
      p_focal_x: focalX,
      p_focal_y: focalY,
      p_product_kind: productKind,
      p_supplement_claim_code: productKind === 'supplement' ? (supplementClaimCode || null) : null,
      p_featured: featured,
      p_made_to_order: madeToOrder,
      p_lead_time_days: madeToOrder ? parsedLead : 0,
      p_min_order_qty: parsedMinQty,
      p_qty_step: parsedStep,
      p_low_stock_threshold: parsedThreshold,
    });
    setSaving(false);

    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }

    resetProductForm();
    setFeedback(intl.formatMessage({ id: 'shop.savedToast' }));
    await onReload();
  };

  const handleInlinePriceBlur = async (prod: ProductRow, priceStr: string) => {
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
      p_allow_prerequest: prod.allow_prerequest,
      p_active: prod.active,
      p_sort_order: prod.sort_order,
      p_product_kind: prod.product_kind ?? 'general',
      p_supplement_claim_code: prod.supplement_claim_code ?? null,
      p_featured: Boolean(prod.featured),
      p_made_to_order: Boolean(prod.made_to_order),
      p_lead_time_days: prod.lead_time_days ?? 0,
      p_min_order_qty: prod.min_order_qty ?? 1,
      p_qty_step: prod.qty_step ?? 1,
      p_low_stock_threshold: prod.low_stock_threshold ?? 3,
    });
    await onReload();
  };

  const handleToggleFeatured = async (prod: ProductRow) => {
    await supabase.rpc('save_product', {
      p_venue_id: venueId,
      p_id: prod.id,
      p_name: prod.name,
      p_description: prod.description,
      p_category: prod.category,
      p_base_price_cents: prod.base_price_cents,
      p_unit: prod.unit,
      p_stock_mode: prod.stock_mode,
      p_stock_qty: prod.stock_qty,
      p_allergens: prod.allergens,
      p_age_restricted: prod.age_restricted,
      p_allow_prerequest: prod.allow_prerequest,
      p_active: prod.active,
      p_sort_order: prod.sort_order,
      p_product_kind: prod.product_kind ?? 'general',
      p_supplement_claim_code: prod.supplement_claim_code ?? null,
      p_featured: !prod.featured,
      p_made_to_order: Boolean(prod.made_to_order),
      p_lead_time_days: prod.lead_time_days ?? 0,
      p_min_order_qty: prod.min_order_qty ?? 1,
      p_qty_step: prod.qty_step ?? 1,
      p_low_stock_threshold: prod.low_stock_threshold ?? 3,
    });
    await onReload();
  };

  const handleRemoveProduct = async (productId: string) => {
    await supabase.rpc('remove_product', { p_product_id: productId });
    setPendingDeleteId(null);
    if (editingId === productId) resetProductForm();
    await onReload();
  };

  const persistOrder = async (orderedIds: string[]) => {
    const { error: err } = await supabase.rpc('reorder_products', {
      p_venue_id: venueId,
      p_product_ids: orderedIds,
    });
    if (!err) await onReload();
  };

  const moveProduct = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= products.length) return;
    const ids = products.map((p) => p.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved!);
    await persistOrder(ids);
  };

  const handleDropOn = async (targetId: string, ev: DragEvent<HTMLLIElement>) => {
    ev.preventDefault();
    if (!draggedId || draggedId === targetId) {
      setDraggedId(null);
      return;
    }
    const ids = products.map((p) => p.id);
    const fromIdx = ids.indexOf(draggedId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) {
      setDraggedId(null);
      return;
    }
    const [moved] = ids.splice(fromIdx, 1);
    ids.splice(toIdx, 0, moved!);
    setDraggedId(null);
    await persistOrder(ids);
  };

  const handleAddVariant = async (productId: string) => {
    if (!varName.trim()) return;
    setError(null);
    const deltaCents = Math.round((Number(varDeltaEur.replace(',', '.')) || 0) * 100);
    const stock = Math.max(0, Math.round(Number(varStock) || 0));
    const { error: err } = await supabase.rpc('save_product_variant', {
      p_venue_id: venueId,
      p_product_id: productId,
      p_name: varName.trim(),
      p_price_delta_cents: deltaCents,
      p_stock_qty: stock,
      p_active: true,
    });
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    setVarName('');
    setVarDeltaEur('0');
    setVarStock('5');
    await onReload();
  };

  const handleDeleteVariant = async (variantId: string) => {
    await supabase.rpc('delete_product_variant', { p_variant_id: variantId });
    await onReload();
  };

  const bundleLineChecks = bundleLines.map((l) =>
    parseStrictInt(l.quantity, { min: 1, max: 100 }),
  );
  const allBundleLinesValid = bundleLineChecks.every((c) => c.ok && c.value !== null);

  const handleAddBundleLine = () => {
    const firstProd = products[0];
    if (!firstProd) return;
    setBundleLines((prev) => [
      ...prev,
      { productId: firstProd.id, variantId: '', quantity: '1', touched: false },
    ]);
  };

  const handleSaveBundle = async (ev: FormEvent) => {
    ev.preventDefault();
    setBundleSubmitted(true);
    if (!bundleName.trim() || bundleLines.length === 0 || !allBundleLinesValid) return;
    setError(null);
    setSavingBundle(true);
    const cents = Math.max(0, Math.round((Number(bundlePriceEur.replace(',', '.')) || 0) * 100));
    const { error: err } = await supabase.rpc('save_shop_bundle', {
      p_venue_id: venueId,
      p_name: bundleName.trim(),
      p_description: bundleDesc.trim(),
      p_price_cents: cents,
      p_items: bundleLines.map((l, idx) => ({
        product_id: l.productId,
        variant_id: l.variantId || null,
        quantity: bundleLineChecks[idx]?.ok && bundleLineChecks[idx]?.value !== null
          ? bundleLineChecks[idx]!.value!
          : 1,
      })),
      p_active: true,
    });
    setSavingBundle(false);
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    setBundleName('');
    setBundleDesc('');
    setBundlePriceEur('24.90');
    setBundleLines([]);
    setBundleSubmitted(false);
    setFeedback(intl.formatMessage({ id: 'shop.savedToast' }));
    await onReload();
  };

  const handleDeleteBundle = async (bundleId: string) => {
    await supabase.rpc('delete_bundle', { p_bundle_id: bundleId });
    await onReload();
  };

  const handleSeedDemo = async () => {
    setError(null);
    setFeedback(null);
    const { error: err } = await supabase.rpc('seed_algemene_winkel_demo', {
      p_venue_id: venueId,
    });
    if (err) {
      setError(intl.formatMessage({ id: mapBookingErrorToI18nKey(err) }));
      return;
    }
    setFeedback(intl.formatMessage({ id: 'shop.demoProductsLoaded' }));
    await onReload();
  };

  return (
    <div className="primo-stack">
      <section className="primo-card primo-card--calm primo-stack">
        <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <h1 className="primo-heading" style={{ margin: 0 }}>
            <FormattedMessage id="catalog.title" />
          </h1>
          {canSeedAlgemeneWinkelDemo && products.length === 0 && (
            <button
              type="button"
              className="primo-btn primo-btn-accent"
              data-testid="shop-seed-demo-btn"
              onClick={() => void handleSeedDemo()}
            >
              <FormattedMessage id="shop.loadDemoProducts" />
            </button>
          )}
        </div>

        {lowStockProducts.length > 0 && (
          <div className="primo-banner primo-banner--warn" role="status" data-testid="shop-low-stock-alert">
            <strong>
              <FormattedMessage id="shop.lowStockAlert" values={{ count: lowStockProducts.length }} />:
            </strong>{' '}
            {lowStockProducts.map((p) => `${p.name} (${p.stock_qty})`).join(' · ')}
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

        <form onSubmit={handleSaveProduct} className="primo-list-item primo-stack">
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="horeca.productName" />
              <input
                className="primo-input"
                data-testid="product-new-name"
                value={name}
                onChange={(ev) => setName(ev.target.value)}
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
                value={priceEur}
                onChange={(ev) => setPriceEur(ev.target.value)}
                required
              />
            </label>
          </div>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="horeca.menuCategory" />
              <input
                className="primo-input"
                value={category}
                onChange={(ev) => setCategory(ev.target.value)}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.unitLabel" />
              <select
                className="primo-select"
                data-testid="shop-product-unit"
                value={unit}
                onChange={(ev) => {
                  const next = ev.target.value as ProductUnit;
                  setUnit(next);
                  if (next === 'l' && Number(minQty) === 1) {
                    setMinQty('500');
                    setQtyStep('100');
                    setStockMode('none');
                  }
                }}
              >
                <option value="piece">{intl.formatMessage({ id: 'shop.unit.piece' })}</option>
                <option value="kg">{intl.formatMessage({ id: 'shop.unit.kg' })}</option>
                <option value="l">{intl.formatMessage({ id: 'shop.unit.l' })}</option>
                <option value="pack">{intl.formatMessage({ id: 'shop.unit.pack' })}</option>
              </select>
            </label>
          </div>

          {showProductKinds && (
            <div className="primo-stack" style={{ gap: 8 }}>
              <label className="primo-field">
                <FormattedMessage id="shop.productKindLabel" />
                <select
                  className="primo-select"
                  data-testid="shop-product-kind"
                  value={productKind}
                  onChange={(ev) => setProductKind(ev.target.value as ProductKind)}
                >
                  {supportedProductKinds.map((k) => (
                    <option key={k} value={k}>
                      {intl.formatMessage({ id: `shop.kind.${k}` })}
                    </option>
                  ))}
                </select>
              </label>

              {productKind === 'supplement' && (
                <div className="primo-list-item primo-stack" style={{ gap: 8 }}>
                  <p style={{ margin: 0, fontSize: 13 }}>
                    <FormattedMessage id="shop.supplementRuleHint" />
                  </p>
                  <label className="primo-field">
                    <FormattedMessage id="shop.supplementClaimLabel" />
                    <select
                      className="primo-select"
                      data-testid="shop-supplement-claim"
                      value={supplementClaimCode}
                      onChange={(ev) => setSupplementClaimCode(ev.target.value)}
                    >
                      <option value="">
                        {intl.formatMessage({ id: 'shop.supplementClaimNone' })}
                      </option>
                      {claimsList.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.nutrient}: {locale === 'en' ? c.claim_en : c.claim_nl}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p style={{ margin: 0, fontSize: 12, fontWeight: 600 }}>
                    <FormattedMessage id="shop.supplementDisclaimer" />
                  </p>
                  {forbiddenWords.length > 0 && (
                    <div className="primo-banner primo-banner--err" role="alert">
                      <FormattedMessage
                        id="shop.supplementForbiddenError"
                        values={{ words: forbiddenWords.join(', ') }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <label className="primo-field">
            <FormattedMessage id="horeca.productDescription" />
            <input
              className="primo-input"
              value={desc}
              onChange={(ev) => setDesc(ev.target.value)}
            />
          </label>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.minQtyLabel" />
              <input
                type="number"
                step="any"
                min="0.001"
                className="primo-input"
                data-testid="shop-product-min-qty"
                value={minQty}
                onChange={(ev) => setMinQty(ev.target.value)}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.qtyStepLabel" />
              <input
                type="number"
                step="any"
                min="0.001"
                className="primo-input"
                value={qtyStep}
                onChange={(ev) => setQtyStep(ev.target.value)}
              />
            </label>
          </div>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.stockModeLabel" />
              <select
                className="primo-select"
                data-testid="shop-product-stock-mode"
                value={madeToOrder ? 'none' : stockMode}
                disabled={madeToOrder}
                onChange={(ev) => setStockMode(ev.target.value as 'none' | 'tracked')}
              >
                <option value="tracked">{intl.formatMessage({ id: 'shop.stockTracked' })}</option>
                <option value="none">{intl.formatMessage({ id: 'shop.stockUnlimited' })}</option>
              </select>
            </label>

            {!madeToOrder && stockMode === 'tracked' ? (
              <div className="primo-grid-2">
                <label className="primo-field">
                  <FormattedMessage id="shop.stockQtyLabel" />
                  <input
                    type="number"
                    min="0"
                    className="primo-input"
                    data-testid="shop-product-stock-qty"
                    value={stockQty}
                    onChange={(ev) => setStockQty(ev.target.value)}
                  />
                </label>
                <label className="primo-field">
                  <FormattedMessage id="shop.lowStockThreshold" />
                  <input
                    type="number"
                    min="0"
                    className="primo-input"
                    value={lowStockThreshold}
                    onChange={(ev) => setLowStockThreshold(ev.target.value)}
                  />
                </label>
              </div>
            ) : (
              <label className="primo-field">
                <FormattedMessage id="shop.madeToOrderLeadDays" />
                <input
                  type="number"
                  min="0"
                  max="60"
                  className="primo-input"
                  value={leadTimeDays}
                  disabled={!madeToOrder}
                  onChange={(ev) => setLeadTimeDays(ev.target.value)}
                />
              </label>
            )}
          </div>

          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="horeca.allergensHint" />
              <input
                className="primo-input"
                value={allergens}
                onChange={(ev) => setAllergens(ev.target.value)}
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="horeca.ageHelp" />
              <select
                className="primo-select"
                value={ageRestricted}
                onChange={(ev) => setAgeRestricted(ev.target.value as AgeRestriction)}
              >
                <option value="none">{intl.formatMessage({ id: 'horeca.ageNone' })}</option>
                <option value="18">{intl.formatMessage({ id: 'horeca.age18Option' })}</option>
                <option value="16">{intl.formatMessage({ id: 'horeca.age16Option' })}</option>
              </select>
            </label>
          </div>

          <div className="primo-row" style={{ gap: 14, flexWrap: 'wrap' }}>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                data-testid="shop-product-featured"
                checked={featured}
                onChange={(ev) => setFeatured(ev.target.checked)}
              />
              <span>
                <FormattedMessage id="shop.featuredToggle" />
              </span>
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                data-testid="shop-product-allow-hold"
                checked={allowPrerequest}
                onChange={(ev) => setAllowPrerequest(ev.target.checked)}
              />
              <span>
                <FormattedMessage id="shop.holdAllowToggle" />
              </span>
            </label>
            <label className="primo-checkbox-row">
              <input
                type="checkbox"
                data-testid="shop-product-made-to-order"
                checked={madeToOrder}
                onChange={(ev) => setMadeToOrder(ev.target.checked)}
              />
              <span>
                <FormattedMessage id="shop.madeToOrder" />
              </span>
            </label>
          </div>

          {featuredCount >= 5 && featured && !editingId && (
            <p style={{ margin: 0, fontSize: 12 }}>
              <FormattedMessage id="shop.featuredLimitHint" />
            </p>
          )}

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
                  setFocalX(0.5);
                  setFocalY(0.5);
                }
              }}
              ownPhotoConfirmed={ownPhotoConfirmed}
              onOwnPhotoConfirmedChange={(ok) => {
                setOwnPhotoConfirmed(ok);
                if (ok) setShowOwnPhotoError(false);
              }}
              bubbleText={photoBubbleText}
              onBubbleTextChange={setPhotoBubbleText}
              existingImageUrl={imageUrl}
              onClearExisting={() => setImageUrl(null)}
              disabled={saving}
              inputTestId="product-photo-input"
              showOwnPhotoError={showOwnPhotoError}
            />
          </div>

          {(photoCandidates
            ? photoCandidates.getDataUrlForChoice(photoChoice, photoBubbleText)
            : imageUrl) && (
            <FocalPointPicker
              imageUrl={
                photoCandidates
                  ? photoCandidates.getDataUrlForChoice(photoChoice, photoBubbleText)
                  : imageUrl!
              }
              focalX={focalX}
              focalY={focalY}
              onChange={(x, y) => {
                setFocalX(x);
                setFocalY(y);
              }}
              aspectRatio="1 / 1"
              testId="product-focal-picker"
            />
          )}

          <div className="primo-row" style={{ gap: 8 }}>
            <button
              type="submit"
              className="primo-btn primo-btn-primary"
              data-testid="product-add"
              disabled={saving || forbiddenWords.length > 0}
            >
              <FormattedMessage id={editingId ? 'common.save' : 'catalog.add'} />
            </button>
            {editingId && (
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                onClick={resetProductForm}
              >
                <FormattedMessage id="common.cancel" />
              </button>
            )}
          </div>
        </form>

        {/* Sortable product catalog list */}
        <p style={{ margin: 0, fontSize: 13 }}>
          <FormattedMessage id="shop.dragReorderHint" />
        </p>

        {products.length === 0 ? (
          <p style={{ margin: 0 }}>
            <FormattedMessage id="shop.catalogEmpty" />
          </p>
        ) : (
          <ul className="primo-list">
            {products.map((prod, idx) => {
              const prodVars = variants.filter((v) => v.product_id === prod.id);
              const claimText = resolveEuHealthClaimText(prod.supplement_claim_code, claimsList, locale);
              return (
                <li
                  key={prod.id}
                  draggable
                  onDragStart={() => setDraggedId(prod.id)}
                  onDragOver={(ev) => ev.preventDefault()}
                  onDrop={(ev) => void handleDropOn(prod.id, ev)}
                  className="primo-list-item primo-stack"
                  data-testid="product-row"
                  style={{
                    gap: 8,
                    opacity: draggedId === prod.id ? 0.55 : 1,
                    cursor: 'grab',
                  }}
                >
                  <div className="primo-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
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
                      <div>
                        <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <strong>{prod.name}</strong>
                          {prod.is_sample && (
                            <span className="primo-badge">
                              <FormattedMessage id="mvp.demoBadge" />
                            </span>
                          )}
                          {prod.featured && (
                            <span className="primo-badge primo-badge--ok">
                              <FormattedMessage id="shop.featuredBadge" />
                            </span>
                          )}
                          {prod.product_kind && prod.product_kind !== 'general' && (
                            <span className="primo-badge">
                              <FormattedMessage id={`shop.kind.${prod.product_kind}`} />
                            </span>
                          )}
                          {prod.age_restricted !== 'none' && (
                            <span className="primo-badge primo-badge--warn">
                              {prod.age_restricted}+
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12 }}>
                          {prod.category ? `${prod.category} · ` : ''}
                          {formatPriceCents(prod.base_price_cents, locale)} / {prod.unit}
                          {prod.min_order_qty && prod.min_order_qty > 1
                            ? ` · min ${prod.min_order_qty} ${prod.unit}`
                            : ''}
                          {prod.made_to_order
                            ? ` · ${intl.formatMessage({ id: 'shop.madeToOrderBadge' }, { days: prod.lead_time_days ?? 0 })}`
                            : prod.stock_mode === 'tracked'
                              ? ` · ${intl.formatMessage({ id: 'shop.stockLeft' }, { count: prod.stock_qty })}`
                              : ''}
                        </div>
                        {claimText && <div style={{ fontSize: 12 }}>{claimText}</div>}
                      </div>
                    </div>

                    <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={prod.name}
                        data-testid="product-price"
                        defaultValue={(prod.base_price_cents / 100).toFixed(2)}
                        onBlur={(ev) => void handleInlinePriceBlur(prod, ev.target.value)}
                        className="primo-input"
                        style={{ width: 82 }}
                      />
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        disabled={idx === 0}
                        aria-label={intl.formatMessage({ id: 'shop.moveUp' })}
                        onClick={() => void moveProduct(idx, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        disabled={idx === products.length - 1}
                        aria-label={intl.formatMessage({ id: 'shop.moveDown' })}
                        onClick={() => void moveProduct(idx, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        onClick={() => void handleToggleFeatured(prod)}
                      >
                        {prod.featured ? '★' : '☆'}
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        onClick={() => loadProductForEdit(prod)}
                      >
                        <FormattedMessage id="common.edit" />
                      </button>
                      <button
                        type="button"
                        className="primo-btn primo-btn-secondary"
                        onClick={() =>
                          setOpenVariantsFor((cur) => (cur === prod.id ? null : prod.id))
                        }
                      >
                        <FormattedMessage id="shop.variantsTitle" /> ({prodVars.length})
                      </button>
                      {pendingDeleteId === prod.id ? (
                        <button
                          type="button"
                          className="primo-btn primo-btn-danger"
                          data-testid="confirm-yes"
                          onClick={() => void handleRemoveProduct(prod.id)}
                        >
                          <FormattedMessage id="common.confirm" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primo-btn primo-btn-danger"
                          data-testid="product-remove"
                          onClick={() => setPendingDeleteId(prod.id)}
                        >
                          <FormattedMessage id="common.delete" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Variants inline panel */}
                  {openVariantsFor === prod.id && (
                    <div className="primo-stack" style={{ paddingTop: 8, borderTop: '1px solid #e2e8f0' }}>
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <input
                          className="primo-input"
                          data-testid="shop-variant-name"
                          placeholder={intl.formatMessage({ id: 'shop.variantName' })}
                          value={varName}
                          onChange={(ev) => setVarName(ev.target.value)}
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          className="primo-input"
                          data-testid="shop-variant-delta"
                          style={{ width: 95 }}
                          placeholder={intl.formatMessage({ id: 'shop.variantDelta' })}
                          value={varDeltaEur}
                          onChange={(ev) => setVarDeltaEur(ev.target.value)}
                        />
                        <input
                          type="number"
                          min="0"
                          className="primo-input"
                          data-testid="shop-variant-stock"
                          style={{ width: 85 }}
                          placeholder={intl.formatMessage({ id: 'shop.variantStock' })}
                          value={varStock}
                          onChange={(ev) => setVarStock(ev.target.value)}
                        />
                        <button
                          type="button"
                          className="primo-btn primo-btn-primary"
                          data-testid="shop-variant-add"
                          onClick={() => void handleAddVariant(prod.id)}
                        >
                          <FormattedMessage id="shop.variantAdd" />
                        </button>
                      </div>

                      {prodVars.length > 0 && (
                        <ul className="primo-list">
                          {prodVars.map((v) => (
                            <li
                              key={v.id}
                              className="primo-list-item primo-row"
                              data-testid="shop-variant-row"
                              style={{ justifyContent: 'space-between' }}
                            >
                              <span>
                                <strong>{v.name}</strong> ·{' '}
                                {formatPriceCents(
                                  Math.max(0, prod.base_price_cents + v.price_delta_cents),
                                  locale,
                                )}
                                {prod.stock_mode === 'tracked'
                                  ? ` · ${intl.formatMessage({ id: 'shop.stockLeft' }, { count: v.stock_qty })}`
                                  : ''}
                              </span>
                              <button
                                type="button"
                                className="primo-btn primo-btn-danger"
                                onClick={() => void handleDeleteVariant(v.id)}
                              >
                                <FormattedMessage id="common.delete" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Bundle Builder (Gift baskets & bulk / feestpakketten) */}
      <section className="primo-card primo-card--calm primo-stack">
        <h2 className="primo-heading" style={{ margin: 0, fontSize: 19 }}>
          <FormattedMessage id="shop.bundlesTitle" />
        </h2>

        <form onSubmit={handleSaveBundle} className="primo-list-item primo-stack">
          <div className="primo-grid-2">
            <label className="primo-field">
              <FormattedMessage id="shop.bundleName" />
              <input
                className="primo-input"
                data-testid="shop-bundle-name"
                value={bundleName}
                onChange={(ev) => setBundleName(ev.target.value)}
                required
              />
            </label>
            <label className="primo-field">
              <FormattedMessage id="shop.bundlePrice" />
              <input
                type="text"
                inputMode="decimal"
                className="primo-input"
                data-testid="shop-bundle-price"
                value={bundlePriceEur}
                onChange={(ev) => setBundlePriceEur(ev.target.value)}
                required
              />
            </label>
          </div>
          <label className="primo-field">
            <FormattedMessage id="shop.bundleDescription" />
            <input
              className="primo-input"
              value={bundleDesc}
              onChange={(ev) => setBundleDesc(ev.target.value)}
            />
          </label>

          <div className="primo-stack" style={{ gap: 6 }}>
            <div className="primo-row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 13 }}>
                <FormattedMessage id="shop.bundleItems" />
              </strong>
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                disabled={products.length === 0}
                onClick={handleAddBundleLine}
              >
                + <FormattedMessage id="shop.bundleAddLine" />
              </button>
            </div>
            {bundleLines.map((line, i) => {
              const lineCheck = bundleLineChecks[i]!;
              const showLineError = (line.touched || bundleSubmitted) && !lineCheck.ok;
              const lineError = showLineError ? formatNumericInputError(intl, lineCheck) : null;
              return (
                <div key={i} className="primo-stack" style={{ gap: 4 }}>
                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <select
                      className="primo-select"
                      value={line.productId}
                      onChange={(ev) =>
                        setBundleLines((prev) =>
                          prev.map((l, idx) =>
                            idx === i ? { ...l, productId: ev.target.value, variantId: '' } : l,
                          ),
                        )
                      }
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      inputMode="numeric"
                      className="primo-input"
                      data-testid={`shop-bundle-line-qty-${i}`}
                      aria-invalid={showLineError || undefined}
                      style={{ width: 76 }}
                      value={line.quantity}
                      onChange={(ev) =>
                        setBundleLines((prev) =>
                          prev.map((l, idx) =>
                            idx === i ? { ...l, quantity: ev.target.value } : l,
                          ),
                        )
                      }
                      onBlur={() =>
                        setBundleLines((prev) =>
                          prev.map((l, idx) => (idx === i ? { ...l, touched: true } : l)),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="primo-btn primo-btn-danger"
                      onClick={() => setBundleLines((prev) => prev.filter((_, idx) => idx !== i))}
                    >
                      ×
                    </button>
                  </div>
                  {lineError && (
                    <span
                      className="primo-field-error"
                      role="alert"
                      data-testid={`shop-bundle-line-qty-error-${i}`}
                    >
                      {lineError}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="shop-bundle-save"
            disabled={
              savingBundle ||
              bundleLines.length === 0 ||
              !bundleName.trim() ||
              !allBundleLinesValid
            }
          >
            <FormattedMessage id="shop.bundleAdd" />
          </button>
        </form>

        {bundles.length === 0 ? (
          <p style={{ margin: 0, fontSize: 14 }}>
            <FormattedMessage id="shop.bundleEmpty" />
          </p>
        ) : (
          <ul className="primo-list">
            {bundles.map((b) => (
              <li
                key={b.id}
                className="primo-list-item primo-row"
                data-testid="shop-bundle-row"
                style={{ justifyContent: 'space-between' }}
              >
                <div>
                  <strong>{b.name}</strong> · {formatPriceCents(b.price_cents, locale)}
                  {b.description && <div style={{ fontSize: 12 }}>{b.description}</div>}
                </div>
                <button
                  type="button"
                  className="primo-btn primo-btn-danger"
                  onClick={() => void handleDeleteBundle(b.id)}
                >
                  <FormattedMessage id="common.delete" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
