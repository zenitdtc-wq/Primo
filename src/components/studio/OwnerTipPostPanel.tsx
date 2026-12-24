import { useMemo, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import { DemoShardsSvg } from '@/components/hub/DemoShardsSvg';
import { PhotoFilterUploader } from '@/components/studio/PhotoFilterUploader';
import { PostReachLine } from '@/components/studio/PostReachLine';
import type { PostReach } from '@/lib/postReach';
import type { ProductRow } from '@/lib/bookingCore';
import { uploadProcessedVenuePhoto } from '@/lib/cartoonFilter';
import type { FilteredPhotoCandidateSet } from '@/lib/photoFilterPipeline';
import { DEFAULT_POP_ART_BUBBLE_TEXT, type PhotoFilterChoice } from '@/lib/photoFilterSession';
import {
  normalizeTipMeta,
  TIP_BODY_MAX,
  TIP_MAX_INGREDIENTS,
  TIP_TITLE_MAX,
  type ModulePostRow,
  type PostsTipsLabelKind,
} from '@/lib/venueModules';

export interface OwnerTipPostPanelProps {
  venueId: string;
  lookSlug: string;
  defaultLabel: PostsTipsLabelKind;
  posts: ModulePostRow[];
  products: ProductRow[];
  postStats: Record<string, PostReach>;
  onSaved: () => Promise<void> | void;
  onToast?: (message: string) => void;
}

/**
 * Owner composer for Recept / Tip posts (P22 §5).
 * One post type ('tip'); label follows sector ('recipe' vs 'tip') and is editable.
 * Optional ingredients list only when label is 'recipe'; optional product or Actie link;
 * send_push defaults to false ("Stuur melding" checkbox).
 */
export function OwnerTipPostPanel({
  venueId,
  lookSlug,
  defaultLabel,
  posts,
  products,
  postStats,
  onSaved,
  onToast,
}: OwnerTipPostPanelProps) {
  const intl = useIntl();

  const tipPosts = useMemo(
    () => posts.filter((p) => p.type === 'tip' && !p.stopped_at),
    [posts],
  );
  const linkableOffers = useMemo(
    () => posts.filter((p) => (p.type === 'offer' || p.type === 'today_deal') && !p.stopped_at),
    [posts],
  );

  const [labelKind, setLabelKind] = useState<PostsTipsLabelKind>(defaultLabel);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [ingredientsRaw, setIngredientsRaw] = useState('');
  const [linkedTarget, setLinkedTarget] = useState('');
  const [sendPush, setSendPush] = useState(false);
  const [photoCandidates, setPhotoCandidates] = useState<FilteredPhotoCandidateSet | null>(null);
  const [photoChoice, setPhotoChoice] = useState<PhotoFilterChoice>('plain');
  const [photoBubbleText, setPhotoBubbleText] = useState<string>(DEFAULT_POP_ART_BUBBLE_TEXT);
  const [ownPhotoConfirmed, setOwnPhotoConfirmed] = useState(false);
  const [showOwnPhotoError, setShowOwnPhotoError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setErrorMsg(null);

    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle || !cleanBody) {
      setErrorMsg(intl.formatMessage({ id: 'tips.requiredFields' }));
      return;
    }

    if (photoCandidates && !ownPhotoConfirmed) {
      setShowOwnPhotoError(true);
      setErrorMsg(intl.formatMessage({ id: 'photo.ownPhotoRequired' }));
      return;
    }

    setSaving(true);
    let imageUrl: string | null = null;
    if (photoCandidates) {
      try {
        imageUrl = await uploadProcessedVenuePhoto(
          supabase,
          venueId,
          'post-tip',
          await photoCandidates.getBlobForChoice(photoChoice, photoBubbleText),
        );
      } catch {
        setSaving(false);
        setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
        return;
      }
    }

    const ingredients =
      labelKind === 'recipe'
        ? ingredientsRaw
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(0, TIP_MAX_INGREDIENTS)
        : [];

    const linkedProductId = linkedTarget.startsWith('product:')
      ? linkedTarget.slice('product:'.length)
      : null;
    const linkedPostId = linkedTarget.startsWith('post:')
      ? linkedTarget.slice('post:'.length)
      : null;

    const { error: rpcErr } = await supabase.rpc('save_tip_post', {
      p_venue_id: venueId,
      p_title: cleanTitle,
      p_body: cleanBody,
      p_label_kind: labelKind,
      p_ingredients: ingredients,
      p_image_url: imageUrl,
      p_linked_product_id: linkedProductId,
      p_linked_post_id: linkedPostId,
      p_send_push: sendPush,
    });

    setSaving(false);
    if (rpcErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    setTitle('');
    setBody('');
    setIngredientsRaw('');
    setLinkedTarget('');
    setSendPush(false);
    setPhotoCandidates(null);
    setPhotoChoice('plain');
    setOwnPhotoConfirmed(false);
    setShowOwnPhotoError(false);
    onToast?.(intl.formatMessage({ id: 'tips.savedToast' }));
    await onSaved();
  };

  const handleDelete = async (postId: string) => {
    const { error: rpcErr } = await supabase.rpc('delete_post', { p_post_id: postId });
    if (rpcErr) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    await onSaved();
  };

  return (
    <section
      className="primo-card primo-card--calm primo-card--ribboned primo-stack"
      data-testid="owner-tip-panel"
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
          <FormattedMessage id={defaultLabel === 'recipe' ? 'tips.ownerTitleRecipe' : 'tips.ownerTitleTip'} />
        </h2>
        <span className="primo-badge">
          <FormattedMessage id={labelKind === 'recipe' ? 'tips.labelRecipe' : 'tips.labelTip'} />
        </span>
      </div>

      {errorMsg && (
        <div className="primo-banner primo-banner--err" role="alert">
          {errorMsg}
        </div>
      )}

      <form onSubmit={(ev) => void handleSubmit(ev)} className="primo-stack" style={{ gap: 10 }}>
        <div className="primo-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 700 }}>
            <FormattedMessage id="tips.labelSelect" />:
          </span>
          <button
            type="button"
            className={`primo-btn ${labelKind === 'recipe' ? 'primo-btn-primary' : 'primo-btn-secondary'}`}
            style={{ minHeight: 34, padding: '4px 10px', fontSize: 13 }}
            aria-pressed={labelKind === 'recipe'}
            data-testid="tip-kind-recipe"
            onClick={() => setLabelKind('recipe')}
          >
            <FormattedMessage id="tips.labelRecipe" />
          </button>
          <button
            type="button"
            className={`primo-btn ${labelKind === 'tip' ? 'primo-btn-primary' : 'primo-btn-secondary'}`}
            style={{ minHeight: 34, padding: '4px 10px', fontSize: 13 }}
            aria-pressed={labelKind === 'tip'}
            data-testid="tip-kind-tip"
            onClick={() => setLabelKind('tip')}
          >
            <FormattedMessage id="tips.labelTip" />
          </button>
        </div>

        <label className="primo-field">
          <FormattedMessage id="tips.titleLabel" />
          <input
            className="primo-input"
            data-testid="tip-title-input"
            value={title}
            maxLength={TIP_TITLE_MAX}
            placeholder={intl.formatMessage({
              id: labelKind === 'recipe' ? 'tips.titlePlaceholderRecipe' : 'tips.titlePlaceholderTip',
            })}
            onChange={(ev) => setTitle(ev.target.value)}
            required
          />
        </label>

        <label className="primo-field">
          <span className="primo-row" style={{ justifyContent: 'space-between' }}>
            <FormattedMessage id="tips.bodyLabel" />
            <small style={{ color: 'var(--p-muted)', fontWeight: 600 }}>
              {body.length}/{TIP_BODY_MAX}
            </small>
          </span>
          <textarea
            className="primo-textarea"
            data-testid="tip-body-input"
            value={body}
            maxLength={TIP_BODY_MAX}
            rows={3}
            onChange={(ev) => setBody(ev.target.value)}
            required
          />
        </label>

        {labelKind === 'recipe' && (
          <label className="primo-field">
            <FormattedMessage id="tips.ingredientsLabel" />
            <textarea
              className="primo-textarea"
              data-testid="tip-ingredients-input"
              value={ingredientsRaw}
              rows={3}
              placeholder={intl.formatMessage({ id: 'tips.ingredientsPlaceholder' })}
              onChange={(ev) => setIngredientsRaw(ev.target.value)}
            />
          </label>
        )}

        {(products.length > 0 || linkableOffers.length > 0) && (
          <label className="primo-field">
            <FormattedMessage id="tips.linkLabel" />
            <select
              className="primo-select"
              data-testid="tip-link-select"
              value={linkedTarget}
              onChange={(ev) => setLinkedTarget(ev.target.value)}
            >
              <option value="">{intl.formatMessage({ id: 'tips.linkNone' })}</option>
              {products.map((pr) => (
                <option key={`product:${pr.id}`} value={`product:${pr.id}`}>
                  {intl.formatMessage({ id: 'tips.linkProductPrefix' }, { name: pr.name })}
                </option>
              ))}
              {linkableOffers.map((po) => (
                <option key={`post:${po.id}`} value={`post:${po.id}`}>
                  {intl.formatMessage({ id: 'tips.linkOfferPrefix' }, { title: po.title })}
                </option>
              ))}
            </select>
          </label>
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
          disabled={saving}
          inputTestId="tip-photo-input"
          showOwnPhotoError={showOwnPhotoError}
        />

        <label className="primo-checkbox-row">
          <input
            type="checkbox"
            checked={sendPush}
            data-testid="tip-send-push"
            disabled={saving}
            onChange={(ev) => setSendPush(ev.target.checked)}
          />
          <span>
            <FormattedMessage id="tips.sendPushLabel" />
          </span>
        </label>

        <button
          type="submit"
          className="primo-btn primo-btn-primary"
          data-testid="tip-save-btn"
          disabled={saving}
        >
          <FormattedMessage id="tips.saveCta" />
        </button>
      </form>

      {tipPosts.length > 0 && (
        <ul className="primo-list">
          {tipPosts.map((p) => {
            const meta = normalizeTipMeta(p.meta, defaultLabel);
            return (
              <li
                key={p.id}
                className="primo-list-item primo-row"
                style={{ justifyContent: 'space-between', alignItems: 'center' }}
              >
                <div className="primo-row" style={{ gap: 10, alignItems: 'center' }}>
                  {p.image_url && (
                    <img
                      src={p.image_url}
                      alt={p.title}
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: 10,
                        objectFit: 'cover',
                        border: '2px solid var(--p-line)',
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <div>
                    <div className="primo-row" style={{ gap: 6, alignItems: 'center' }}>
                      <strong>{p.title}</strong>
                      <span className="primo-badge">
                        <FormattedMessage
                          id={meta.label_kind === 'recipe' ? 'tips.labelRecipe' : 'tips.labelTip'}
                        />
                      </span>
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>{p.body}</p>
                    <PostReachLine postId={p.id} reach={postStats[p.id]} />
                  </div>
                </div>
                <button
                  type="button"
                  className="primo-btn primo-btn-danger"
                  onClick={() => void handleDelete(p.id)}
                >
                  <FormattedMessage id="common.delete" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
