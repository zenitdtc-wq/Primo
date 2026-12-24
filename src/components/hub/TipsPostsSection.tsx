import { FormattedMessage } from 'react-intl';
import type { ProductRow } from '@/lib/bookingCore';
import {
  normalizeTipMeta,
  type ModulePostRow,
  type PostsTipsLabelKind,
} from '@/lib/venueModules';

export interface TipsPostsSectionProps {
  posts: readonly ModulePostRow[];
  defaultLabel: PostsTipsLabelKind;
  products: readonly ProductRow[];
  allPosts: readonly ModulePostRow[];
  onOpenPost: (postId: string) => void;
  onOpenProduct?: (productId: string) => void;
}

/**
 * Customer Recept / Tip section on /v/:slug (P22 §5).
 * Strictly returns null when module is off or no tip posts exist.
 */
export function TipsPostsSection({
  posts,
  defaultLabel,
  products,
  allPosts,
  onOpenPost,
  onOpenProduct,
}: TipsPostsSectionProps) {
  if (posts.length === 0) {
    return null;
  }

  return (
    <section className="primo-tips-section" data-testid="hub-tips-section">
      <h2 className="primo-hub-section-title" style={{ margin: '0 0 8px' }}>
        <FormattedMessage
          id={defaultLabel === 'recipe' ? 'tips.sectionHeadingRecipe' : 'tips.sectionHeadingTip'}
        />
      </h2>
      <div className="primo-tips-list">
        {posts.map((post) => {
          const meta = normalizeTipMeta(post.meta, defaultLabel);
          const linkedProduct = meta.linked_product_id
            ? products.find((pr) => pr.id === meta.linked_product_id) ?? null
            : null;
          const linkedOffer = meta.linked_post_id
            ? allPosts.find((p) => p.id === meta.linked_post_id && !p.stopped_at) ?? null
            : null;

          return (
            <article
              key={post.id}
              className="primo-tip-card"
              data-testid="hub-tip-card"
              data-post-id={post.id}
              data-tip-kind={meta.label_kind}
            >
              {post.image_url && (
                <img
                  src={post.image_url}
                  alt={post.title}
                  className="primo-tip-card-img"
                  loading="lazy"
                />
              )}
              <div className="primo-tip-card-body">
                <span className="primo-tip-badge">
                  <FormattedMessage
                    id={meta.label_kind === 'recipe' ? 'tips.labelRecipe' : 'tips.labelTip'}
                  />
                </span>
                <h3 className="primo-tip-card-title">{post.title}</h3>
                <p className="primo-tip-card-text">{post.body}</p>

                {meta.label_kind === 'recipe' && meta.ingredients.length > 0 && (
                  <div className="primo-tip-ingredients" data-testid="hub-tip-ingredients">
                    <strong className="primo-tip-ingredients-title">
                      <FormattedMessage id="tips.ingredientsHeading" />
                    </strong>
                    <ul className="primo-tip-ingredients-list">
                      {meta.ingredients.map((item, idx) => (
                        <li key={`${post.id}-ing-${idx}`}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {(linkedProduct || linkedOffer) && (
                  <div className="primo-tip-links">
                    {linkedProduct && onOpenProduct && (
                      <button
                        type="button"
                        className="primo-hub-btn primo-hub-btn--outline-accent primo-tip-link-btn"
                        data-testid="hub-tip-linked-product"
                        onClick={() => onOpenProduct(linkedProduct.id)}
                      >
                        <FormattedMessage
                          id="tips.viewLinkedProduct"
                          values={{ name: linkedProduct.name }}
                        />
                      </button>
                    )}
                    {linkedOffer && (
                      <button
                        type="button"
                        className="primo-hub-btn primo-hub-btn--outline-accent primo-tip-link-btn"
                        data-testid="hub-tip-linked-offer"
                        onClick={() => onOpenPost(linkedOffer.id)}
                      >
                        <FormattedMessage
                          id="tips.viewLinkedOffer"
                          values={{ title: linkedOffer.title }}
                        />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
