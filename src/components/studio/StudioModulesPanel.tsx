import { useEffect, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { supabase } from '@/lib/supabase';
import type { PostsTipsLabelKind, VenueModulesConfig } from '@/lib/venueModules';

export interface StudioModulesPanelProps {
  venueId: string;
  modules: VenueModulesConfig;
  isOwner: boolean;
  /** False when venue tone is sober or Look disables primeurs/deals (mirrors venue_shows_primeurs). */
  showPrimeurs: boolean;
  onSaved: () => Promise<void> | void;
}

/**
 * Studio -> Instellingen -> "Modules" (P22 §1 & §2).
 * Owner-only switches for today_deal, week_deals, posts_tips (+ Recept/Tip label).
 * When showPrimeurs is false (sober category/Look), today_deal and week_deals are disabled with explanation.
 */
export function StudioModulesPanel({
  venueId,
  modules,
  isOwner,
  showPrimeurs,
  onSaved,
}: StudioModulesPanelProps) {
  const intl = useIntl();
  const [todayDeal, setTodayDeal] = useState(modules.today_deal);
  const [weekDeals, setWeekDeals] = useState(modules.week_deals);
  const [postsTips, setPostsTips] = useState(modules.posts_tips);
  const [tipsLabel, setTipsLabel] = useState<PostsTipsLabelKind>(modules.posts_tips_label);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTodayDeal(modules.today_deal);
    setWeekDeals(modules.week_deals);
    setPostsTips(modules.posts_tips);
    setTipsLabel(modules.posts_tips_label);
  }, [modules.today_deal, modules.week_deals, modules.posts_tips, modules.posts_tips_label]);

  const persist = async (next: {
    today_deal: boolean;
    week_deals: boolean;
    posts_tips: boolean;
    posts_tips_label: PostsTipsLabelKind;
  }) => {
    if (!isOwner || saving) return;
    setSaving(true);
    setError(null);
    setFeedback(null);

    const { error: rpcErr } = await supabase.rpc('save_venue_modules', {
      p_venue_id: venueId,
      p_today_deal: next.today_deal,
      p_week_deals: next.week_deals,
      p_posts_tips: next.posts_tips,
      p_posts_tips_label: next.posts_tips_label,
    });

    setSaving(false);
    if (rpcErr) {
      setError(intl.formatMessage({ id: 'errors.forbidden' }));
      return;
    }

    setFeedback(intl.formatMessage({ id: 'modules.savedToast' }));
    await onSaved();
  };

  const handleToggle = (key: 'today_deal' | 'week_deals' | 'posts_tips', checked: boolean) => {
    const next = {
      today_deal: key === 'today_deal' ? checked : todayDeal,
      week_deals: key === 'week_deals' ? checked : weekDeals,
      posts_tips: key === 'posts_tips' ? checked : postsTips,
      posts_tips_label: tipsLabel,
    };
    setTodayDeal(next.today_deal);
    setWeekDeals(next.week_deals);
    setPostsTips(next.posts_tips);
    void persist(next);
  };

  const handleLabelChange = (nextLabel: PostsTipsLabelKind) => {
    setTipsLabel(nextLabel);
    void persist({
      today_deal: todayDeal,
      week_deals: weekDeals,
      posts_tips: postsTips,
      posts_tips_label: nextLabel,
    });
  };

  const dealsBlocked = !showPrimeurs;

  return (
    <section
      className="primo-card primo-card--calm primo-stack"
      data-testid="studio-modules-panel"
      style={{ gap: 12 }}
    >
      <div className="primo-stack" style={{ gap: 4 }}>
        <h2 className="primo-heading" style={{ margin: 0, fontSize: 18 }}>
          <FormattedMessage id="modules.title" />
        </h2>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
          <FormattedMessage id="modules.hint" />
        </p>
      </div>

      {!isOwner && (
        <p className="primo-banner" role="status" style={{ margin: 0, fontSize: 13 }}>
          <FormattedMessage id="modules.ownerOnlyHint" />
        </p>
      )}

      {dealsBlocked && (
        <p
          className="primo-banner"
          role="status"
          data-testid="modules-sober-blocked-hint"
          style={{ margin: 0, fontSize: 13 }}
        >
          <FormattedMessage id="modules.disabledBySoberHint" />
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

      <div className="primo-stack" style={{ gap: 10 }}>
        <label className="primo-module-row">
          <div className="primo-stack" style={{ gap: 2, flex: 1 }}>
            <strong>
              <FormattedMessage id="modules.todayDealTitle" />
            </strong>
            <small style={{ color: 'var(--p-muted)', fontSize: 12.5 }}>
              <FormattedMessage id="modules.todayDealDesc" />
            </small>
          </div>
          <input
            type="checkbox"
            checked={dealsBlocked ? false : todayDeal}
            disabled={!isOwner || saving || dealsBlocked}
            data-testid="module-toggle-today_deal"
            onChange={(ev) => handleToggle('today_deal', ev.target.checked)}
          />
        </label>

        <label className="primo-module-row">
          <div className="primo-stack" style={{ gap: 2, flex: 1 }}>
            <strong>
              <FormattedMessage id="modules.weekDealsTitle" />
            </strong>
            <small style={{ color: 'var(--p-muted)', fontSize: 12.5 }}>
              <FormattedMessage id="modules.weekDealsDesc" />
            </small>
          </div>
          <input
            type="checkbox"
            checked={dealsBlocked ? false : weekDeals}
            disabled={!isOwner || saving || dealsBlocked}
            data-testid="module-toggle-week_deals"
            onChange={(ev) => handleToggle('week_deals', ev.target.checked)}
          />
        </label>

        <label className="primo-module-row">
          <div className="primo-stack" style={{ gap: 2, flex: 1 }}>
            <strong>
              <FormattedMessage id="modules.postsTipsTitle" />
            </strong>
            <small style={{ color: 'var(--p-muted)', fontSize: 12.5 }}>
              <FormattedMessage id="modules.postsTipsDesc" />
            </small>
          </div>
          <input
            type="checkbox"
            checked={postsTips}
            disabled={!isOwner || saving}
            data-testid="module-toggle-posts_tips"
            onChange={(ev) => handleToggle('posts_tips', ev.target.checked)}
          />
        </label>

        {postsTips && (
          <div
            className="primo-row"
            style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', paddingLeft: 4 }}
          >
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              <FormattedMessage id="modules.tipsLabelChoice" />:
            </span>
            <button
              type="button"
              className={`primo-btn ${tipsLabel === 'recipe' ? 'primo-btn-primary' : 'primo-btn-secondary'}`}
              style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }}
              aria-pressed={tipsLabel === 'recipe'}
              disabled={!isOwner || saving}
              data-testid="module-tips-label-recipe"
              onClick={() => handleLabelChange('recipe')}
            >
              <FormattedMessage id="tips.labelRecipe" />
            </button>
            <button
              type="button"
              className={`primo-btn ${tipsLabel === 'tip' ? 'primo-btn-primary' : 'primo-btn-secondary'}`}
              style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }}
              aria-pressed={tipsLabel === 'tip'}
              disabled={!isOwner || saving}
              data-testid="module-tips-label-tip"
              onClick={() => handleLabelChange('tip')}
            >
              <FormattedMessage id="tips.labelTip" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
