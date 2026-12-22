import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  fetchAllCategories,
  filterCategories,
  resolveCategoryName,
  type CategoryRow,
  type CategoryStatus,
  type CategoryTone,
  type VenueSuggestionRow,
  type WaitlistEntryRow,
  type WaitlistSummaryRow,
} from '@/lib/categories';
import { PrimoHeader } from '@/components/PrimoHeader';
import { MfaGate } from '@/components/MfaGate';
import {
  AdminWelcomePacksPanel,
  type AdminWelcomePackRow,
} from '@/components/admin/AdminWelcomePacksPanel';
import {
  AdminVenuesPanel,
  type AdminVenueRow,
} from '@/components/admin/AdminVenuesPanel';
import { AdminLooksOverviewPanel } from '@/components/admin/AdminLooksOverviewPanel';
import { ALL_LOOKS } from '@/lib/looks';
import { fetchConversationMessages, type AdminChatReportRow, type ChatMessageRow } from '@/lib/chat';

type AdminTab =
  | 'venues'
  | 'categories'
  | 'waitlists'
  | 'suggestions'
  | 'prospects'
  | 'welcome_packs'
  | 'looks'
  | 'chat_reports';

interface AdminProspectRow {
  id: string;
  name: string;
  contact_name: string;
  contact_phone: string | null;
  contact_email: string | null;
  status: string;
  source: string;
  notes: string;
  created_at: string;
}

const LOOK_OPTIONS = ALL_LOOKS.map((l) => l.slug);

export function AdminPage() {
  const intl = useIntl();
  const navigate = useNavigate();
  const { locale } = useLocale();
  const { user, profile, aal, loading: authLoading } = useAuth();

  const [tab, setTab] = useState<AdminTab>('categories');
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CategoryRow | null>(null);

  const [editStatus, setEditStatus] = useState<CategoryStatus>('coming_soon');
  const [editPitchNl, setEditPitchNl] = useState('');
  const [editPitchEn, setEditPitchEn] = useState('');
  const [editAttentionNl, setEditAttentionNl] = useState('');
  const [editAttentionVerified, setEditAttentionVerified] = useState(false);
  const [editStarterAllowed, setEditStarterAllowed] = useState(true);
  const [editRegulated, setEditRegulated] = useState(false);
  const [editTone, setEditTone] = useState<CategoryTone>('normal');
  const [editLookSlug, setEditLookSlug] = useState('bistro');
  const [editAccentColor, setEditAccentColor] = useState('#E07A5F');

  const [waitlistSummary, setWaitlistSummary] = useState<WaitlistSummaryRow[]>([]);
  const [selectedWaitlistCat, setSelectedWaitlistCat] = useState<WaitlistSummaryRow | null>(null);
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntryRow[]>([]);
  const [suggestions, setSuggestions] = useState<VenueSuggestionRow[]>([]);
  const [prospects, setProspects] = useState<AdminProspectRow[]>([]);
  const [venues, setVenues] = useState<AdminVenueRow[]>([]);
  const [venuesError, setVenuesError] = useState<string | null>(null);
  const [welcomePacks, setWelcomePacks] = useState<AdminWelcomePackRow[]>([]);
  const [chatReports, setChatReports] = useState<AdminChatReportRow[]>([]);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [selectedReportMsgs, setSelectedReportMsgs] = useState<ChatMessageRow[]>([]);

  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate(`/login?next=${encodeURIComponent('/admin')}`, { replace: true });
    }
  }, [authLoading, user, navigate]);

  const loadAdminData = useCallback(async () => {
    if (!isSupabaseConfigured || !profile?.is_admin || aal !== 'aal2') {
      return;
    }

    setLoadingData(true);
    setError(null);
    setVenuesError(null);
    try {
      const [cats, wlSumRes, suggRes, prospectsRes, packsRes, venuesRes, reportsRes] = await Promise.all([
        fetchAllCategories(),
        supabase.rpc('admin_waitlist_summary'),
        supabase.rpc('admin_list_suggestions', { p_limit: 20, p_offset: 0 }),
        supabase.rpc('admin_list_prospects', { p_limit: 20, p_offset: 0 }),
        supabase.rpc('admin_list_welcome_packs'),
        supabase.rpc('admin_list_venues'),
        supabase.rpc('admin_list_chat_reports', { p_status: 'all' }),
      ]);

      setCategories(cats);
      setChatReports(Array.isArray(reportsRes.data) ? (reportsRes.data as AdminChatReportRow[]) : []);
      if (wlSumRes.error) {
        setError(intl.formatMessage({ id: 'errors.forbidden' }));
      } else {
        setWaitlistSummary(
          ((wlSumRes.data as Array<Record<string, unknown>> | null) ?? []).map((row) => ({
            category_id: String(row.category_id),
            slug: String(row.slug),
            name_nl: String(row.name_nl),
            name_en: String(row.name_en ?? ''),
            group_nl: String(row.group_nl),
            status: row.status as CategoryStatus,
            waitlist_count: Number(row.waitlist_count ?? 0),
            starter_count: Number(row.starter_count ?? 0),
            latest_at: String(row.latest_at ?? ''),
          })),
        );
      }

      if (!suggRes.error) {
        setSuggestions((suggRes.data as VenueSuggestionRow[] | null) ?? []);
      }
      if (!prospectsRes.error && Array.isArray(prospectsRes.data)) {
        setProspects(prospectsRes.data as AdminProspectRow[]);
      }
      if (!packsRes.error && Array.isArray(packsRes.data)) {
        setWelcomePacks(packsRes.data as AdminWelcomePackRow[]);
      }
      if (venuesRes.error) {
        setVenues([]);
        setVenuesError(venuesRes.error.message || intl.formatMessage({ id: 'errors.generic' }));
      } else if (Array.isArray(venuesRes.data)) {
        setVenues(venuesRes.data as AdminVenueRow[]);
        setVenuesError(null);
      } else {
        setVenues([]);
        setVenuesError(intl.formatMessage({ id: 'errors.generic' }));
      }
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : intl.formatMessage({ id: 'errors.generic' });
      setError(msg);
      setVenuesError(msg);
    } finally {
      setLoadingData(false);
    }
  }, [profile?.is_admin, aal, intl]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const openEditor = (cat: CategoryRow) => {
    setEditing(cat);
    setEditStatus(cat.status);
    setEditPitchNl(cat.pitch_nl);
    setEditPitchEn(cat.pitch_en);
    setEditAttentionNl(cat.attention_nl ?? '');
    setEditAttentionVerified(cat.attention_verified);
    setEditStarterAllowed(cat.starter_allowed);
    setEditRegulated(cat.regulated);
    setEditTone(cat.tone);
    setEditLookSlug(cat.look_slug);
    setEditAccentColor(cat.accent_color);
    setFeedback(null);
    setError(null);
  };

  const handleSaveCategory = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setFeedback(null);
    setError(null);

    if (
      editStatus === 'live' &&
      editing.status !== 'live' &&
      editAttentionNl.trim() !== '' &&
      !editAttentionVerified
    ) {
      setError(intl.formatMessage({ id: 'admin.attentionRequiredForLive' }));
      return;
    }

    setSaving(true);
    const { data, error: rpcErr } = await supabase.rpc('admin_update_category', {
      p_category_id: editing.id,
      p_status: editStatus,
      p_pitch_nl: editPitchNl.trim(),
      p_pitch_en: editPitchEn.trim(),
      p_attention_nl: editAttentionNl.trim() || null,
      p_attention_verified: editAttentionVerified,
      p_starter_allowed: editStarterAllowed,
      p_regulated: editRegulated,
      p_tone: editTone,
      p_look_slug: editLookSlug,
      p_accent_color: editAccentColor.trim(),
    });
    setSaving(false);

    if (rpcErr || !data) {
      setError(rpcErr?.message || intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    const updated = data as CategoryRow;
    setCategories((prev) => prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)));
    setEditing(updated);
    setFeedback(intl.formatMessage({ id: 'admin.saved' }));
  };

  const handleSelectWaitlistCategory = async (row: WaitlistSummaryRow) => {
    setSelectedWaitlistCat(row);
    const { data } = await supabase.rpc('admin_list_waitlist', {
      p_category_id: row.category_id,
      p_limit: 20,
      p_offset: 0,
    });
    setWaitlistEntries((data as WaitlistEntryRow[] | null) ?? []);
  };

  const filteredCategories = useMemo(() => filterCategories(categories, search), [categories, search]);

  return (
    <div className="primo-stage" data-skin="bistro">
      <PrimoHeader />
      <main className="primo-shell primo-shell--wide">
        <section className="primo-card primo-card--calm primo-stack">
          <h1 className="primo-heading">
            <FormattedMessage id="admin.title" />
          </h1>

          {authLoading ? (
            <p style={{ margin: 0 }}>
              <FormattedMessage id="common.loading" />
            </p>
          ) : !profile?.is_admin ? (
            <div className="primo-banner primo-banner--err" role="alert" data-testid="admin-access-denied">
              <FormattedMessage id="admin.accessDenied" />
            </div>
          ) : (
            <MfaGate>
              <div className="primo-stack">
                <div className="primo-row" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'venues'}
                    className={`primo-chip${tab === 'venues' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-venues"
                    onClick={() => setTab('venues')}
                  >
                    <FormattedMessage id="admin.venues" /> ({venues.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'categories'}
                    className={`primo-chip${tab === 'categories' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-categories"
                    onClick={() => setTab('categories')}
                  >
                    <FormattedMessage id="admin.categories" /> ({categories.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'waitlists'}
                    className={`primo-chip${tab === 'waitlists' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-waitlists"
                    onClick={() => setTab('waitlists')}
                  >
                    <FormattedMessage id="admin.waitlists" /> ({waitlistSummary.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'suggestions'}
                    className={`primo-chip${tab === 'suggestions' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-suggestions"
                    onClick={() => setTab('suggestions')}
                  >
                    <FormattedMessage id="admin.suggestions" /> ({suggestions.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'prospects'}
                    className={`primo-chip${tab === 'prospects' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-prospects"
                    onClick={() => setTab('prospects')}
                  >
                    <FormattedMessage id="admin.prospects" /> ({prospects.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'welcome_packs'}
                    className={`primo-chip${tab === 'welcome_packs' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-welcome-packs"
                    onClick={() => setTab('welcome_packs')}
                  >
                    <FormattedMessage id="primoCode.adminTitle" /> ({welcomePacks.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'looks'}
                    className={`primo-chip${tab === 'looks' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-looks"
                    onClick={() => setTab('looks')}
                  >
                    <FormattedMessage id="admin.looksOverview" /> (
                    {categories.filter((c) => c.status !== 'excluded').length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'chat_reports'}
                    className={`primo-chip${tab === 'chat_reports' ? ' primo-chip--active' : ''}`}
                    data-testid="admin-tab-chat-reports"
                    onClick={() => setTab('chat_reports')}
                  >
                    <FormattedMessage id="chat.adminReportsTab" /> ({chatReports.filter((r) => r.status === 'open').length})
                  </button>
                </div>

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

                {loadingData && (
                  <p style={{ margin: 0 }}>
                    <FormattedMessage id="common.loading" />
                  </p>
                )}

                {tab === 'venues' && (
                  <AdminVenuesPanel
                    venues={venues}
                    error={venuesError}
                    onRetry={() => void loadAdminData()}
                  />
                )}

                {tab === 'categories' && (
                  <div className={editing ? 'primo-admin-12' : 'primo-stack'}>
                    <div className={editing ? 'primo-admin-12-main primo-stack' : 'primo-stack'}>
                      <div className="primo-field">
                        <label className="primo-label" htmlFor="admin-category-filter">
                          <FormattedMessage id="common.search" />
                        </label>
                        <input
                          id="admin-category-filter"
                          type="search"
                          className="primo-input"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder={intl.formatMessage({ id: 'admin.filterPlaceholder' })}
                        />
                      </div>

                      <div className="primo-table-wrap">
                        <table className="primo-admin-table">
                          <thead>
                            <tr>
                              <th><FormattedMessage id="common.name" /></th>
                              <th><FormattedMessage id="common.status" /></th>
                              <th><FormattedMessage id="admin.look" /></th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {filteredCategories.map((cat) => (
                              <tr key={cat.id} data-testid={`admin-category-row-${cat.slug}`}>
                                <td>
                                  <strong>{resolveCategoryName(cat, locale)}</strong>
                                  <div style={{ fontSize: 12 }}>{cat.group_nl} · {cat.business_type ?? '—'}</div>
                                </td>
                                <td>{cat.status}</td>
                                <td>{cat.look_slug}</td>
                                <td>
                                  <button
                                    type="button"
                                    className="primo-btn primo-btn-secondary"
                                    onClick={() => openEditor(cat)}
                                  >
                                    <FormattedMessage id="admin.editCategory" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {editing && (
                      <form
                        className="primo-list-item primo-stack primo-admin-12-side"
                        onSubmit={(e) => void handleSaveCategory(e)}
                        data-testid="admin-category-editor"
                      >
                        <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>
                            {resolveCategoryName(editing, locale)} ({editing.slug})
                          </strong>
                          <button
                            type="button"
                            className="primo-btn primo-btn-secondary"
                            onClick={() => setEditing(null)}
                          >
                            <FormattedMessage id="common.close" />
                          </button>
                        </div>

                        <div className="primo-grid-2">
                          <div className="primo-field">
                            <label className="primo-label" htmlFor="admin-category-status">
                              <FormattedMessage id="common.status" />
                            </label>
                            <select
                              id="admin-category-status"
                              data-testid="admin-category-status"
                              className="primo-input"
                              value={editStatus}
                              onChange={(e) => setEditStatus(e.target.value as CategoryStatus)}
                            >
                              <option value="live">{intl.formatMessage({ id: 'sectors.statusLive' })}</option>
                              <option value="coming_soon">{intl.formatMessage({ id: 'sectors.statusComingSoon' })}</option>
                              <option value="later">{intl.formatMessage({ id: 'sectors.statusLater' })}</option>
                              <option value="excluded">{intl.formatMessage({ id: 'sectors.statusExcluded' })}</option>
                            </select>
                          </div>

                          <div className="primo-field">
                            <label className="primo-label" htmlFor="admin-category-tone">
                              <FormattedMessage id="admin.tone" />
                            </label>
                            <select
                              id="admin-category-tone"
                              className="primo-input"
                              value={editTone}
                              onChange={(e) => setEditTone(e.target.value as CategoryTone)}
                            >
                              <option value="normal">{intl.formatMessage({ id: 'admin.toneNormal' })}</option>
                              <option value="sober">{intl.formatMessage({ id: 'admin.toneSober' })}</option>
                            </select>
                          </div>
                        </div>

                        <div className="primo-grid-2">
                          <div className="primo-field">
                            <label className="primo-label" htmlFor="admin-category-look">
                              <FormattedMessage id="admin.look" />
                            </label>
                            <select
                              id="admin-category-look"
                              className="primo-input"
                              value={editLookSlug}
                              onChange={(e) => setEditLookSlug(e.target.value)}
                            >
                              {LOOK_OPTIONS.map((look) => (
                                <option key={look} value={look}>
                                  {look}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="primo-field">
                            <label className="primo-label" htmlFor="admin-category-accent">
                              <FormattedMessage id="admin.accent" />
                            </label>
                            <input
                              id="admin-category-accent"
                              className="primo-input"
                              value={editAccentColor}
                              onChange={(e) => setEditAccentColor(e.target.value)}
                            />
                          </div>
                        </div>

                        <div className="primo-field">
                          <label className="primo-label" htmlFor="admin-category-pitch-nl">
                            <FormattedMessage id="admin.pitchNl" />
                          </label>
                          <textarea
                            id="admin-category-pitch-nl"
                            className="primo-input"
                            rows={2}
                            value={editPitchNl}
                            onChange={(e) => setEditPitchNl(e.target.value)}
                          />
                        </div>

                        <div className="primo-field">
                          <label className="primo-label" htmlFor="admin-category-pitch-en">
                            <FormattedMessage id="admin.pitchEn" />
                          </label>
                          <textarea
                            id="admin-category-pitch-en"
                            className="primo-input"
                            rows={2}
                            value={editPitchEn}
                            onChange={(e) => setEditPitchEn(e.target.value)}
                          />
                        </div>

                        <div className="primo-field">
                          <label className="primo-label" htmlFor="admin-category-attention">
                            <FormattedMessage id="admin.attentionNote" />
                          </label>
                          <textarea
                            id="admin-category-attention"
                            className="primo-input"
                            rows={2}
                            value={editAttentionNl}
                            onChange={(e) => setEditAttentionNl(e.target.value)}
                          />
                        </div>

                        <label className="primo-checkbox-row" htmlFor="admin-category-attention-verified">
                          <input
                            id="admin-category-attention-verified"
                            data-testid="admin-category-attention-verified"
                            type="checkbox"
                            checked={editAttentionVerified}
                            onChange={(e) => setEditAttentionVerified(e.target.checked)}
                          />
                          <span>
                            <FormattedMessage id="admin.attentionVerified" />
                          </span>
                        </label>

                        <label className="primo-checkbox-row" htmlFor="admin-category-starter">
                          <input
                            id="admin-category-starter"
                            type="checkbox"
                            checked={editStarterAllowed}
                            onChange={(e) => setEditStarterAllowed(e.target.checked)}
                          />
                          <span>
                            <FormattedMessage id="admin.starterAllowed" />
                          </span>
                        </label>

                        <label className="primo-checkbox-row" htmlFor="admin-category-regulated">
                          <input
                            id="admin-category-regulated"
                            type="checkbox"
                            checked={editRegulated}
                            onChange={(e) => setEditRegulated(e.target.checked)}
                          />
                          <span>
                            <FormattedMessage id="admin.regulated" />
                          </span>
                        </label>

                        <div>
                          <button
                            type="submit"
                            className="primo-btn primo-btn-primary"
                            data-testid="admin-category-save"
                            disabled={saving}
                          >
                            <FormattedMessage id={saving ? 'common.loading' : 'common.save'} />
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                {tab === 'waitlists' && (
                  <div className="primo-stack">
                    {waitlistSummary.length === 0 ? (
                      <p style={{ margin: 0 }}>
                        <FormattedMessage id="admin.waitlistEmpty" />
                      </p>
                    ) : (
                      <div className="primo-table-wrap">
                        <table className="primo-admin-table">
                          <thead>
                            <tr>
                              <th><FormattedMessage id="common.name" /></th>
                              <th><FormattedMessage id="common.status" /></th>
                              <th><FormattedMessage id="admin.waitlists" /></th>
                            </tr>
                          </thead>
                          <tbody>
                            {waitlistSummary.map((row) => (
                              <tr key={row.category_id} data-testid={`admin-waitlist-row-${row.slug}`}>
                                <td>
                                  <button
                                    type="button"
                                    className="primo-btn primo-btn-secondary"
                                    onClick={() => void handleSelectWaitlistCategory(row)}
                                  >
                                    {locale === 'en' && row.name_en ? row.name_en : row.name_nl}
                                  </button>
                                </td>
                                <td>{row.status}</td>
                                <td>
                                  <strong>
                                    <FormattedMessage
                                      id="admin.waitlistCount"
                                      values={{ count: row.waitlist_count }}
                                    />
                                  </strong>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {selectedWaitlistCat && (
                      <div className="primo-stack">
                        <h2 className="primo-heading">
                          <FormattedMessage
                            id="admin.waitlistEntriesTitle"
                            values={{ category: selectedWaitlistCat.name_nl }}
                          />
                        </h2>
                        <ul className="primo-list">
                          {waitlistEntries.map((entry) => (
                            <li key={entry.id} className="primo-list-item">
                              <strong>{entry.business_name}</strong> · {entry.city}
                              <div style={{ fontSize: 13 }}>
                                {entry.contact_name} · {entry.email}
                                {entry.phone ? ` · ${entry.phone}` : ''} ·{' '}
                                {formatBrusselsDateTime(entry.created_at, locale)}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {tab === 'suggestions' && (
                  <div className="primo-stack">
                    {suggestions.length === 0 ? (
                      <p style={{ margin: 0 }}>
                        <FormattedMessage id="admin.suggestionsEmpty" />
                      </p>
                    ) : (
                      <div className="primo-table-wrap">
                        <table className="primo-admin-table">
                          <thead>
                            <tr>
                              <th><FormattedMessage id="onboarding.businessName" /></th>
                              <th><FormattedMessage id="common.city" /></th>
                              <th><FormattedMessage id="common.date" /></th>
                            </tr>
                          </thead>
                          <tbody>
                            {suggestions.map((s) => (
                              <tr key={s.id} data-testid="admin-suggestion-row">
                                <td>
                                  <strong>{s.business_name}</strong>
                                  <div style={{ fontSize: 12 }}>
                                    {s.category_name_nl ?? '—'}
                                    {s.contact ? ` · ${s.contact}` : ''}
                                  </div>
                                </td>
                                <td>{s.city}</td>
                                <td>{formatBrusselsDateTime(s.created_at, locale)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
                {tab === 'prospects' && (
                  <div className="primo-stack">
                    {prospects.length === 0 ? (
                      <p style={{ margin: 0 }}>
                        <FormattedMessage id="admin.prospectsEmpty" />
                      </p>
                    ) : (
                      <div className="primo-table-wrap">
                        <table className="primo-admin-table">
                          <thead>
                            <tr>
                              <th><FormattedMessage id="onboarding.businessName" /></th>
                              <th><FormattedMessage id="common.name" /></th>
                              <th><FormattedMessage id="common.status" /></th>
                              <th><FormattedMessage id="common.date" /></th>
                            </tr>
                          </thead>
                          <tbody>
                            {prospects.map((p) => (
                              <tr key={p.id} data-testid="admin-prospect-row">
                                <td>
                                  <strong>{p.name}</strong>
                                  <div style={{ fontSize: 12 }}>
                                    {[p.contact_phone, p.contact_email].filter(Boolean).join(' · ') || '—'}
                                  </div>
                                </td>
                                <td>{p.contact_name || '—'}</td>
                                <td>{p.status}</td>
                                <td>{formatBrusselsDateTime(p.created_at, locale)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
                {tab === 'welcome_packs' && (
                  <AdminWelcomePacksPanel packs={welcomePacks} onReload={loadAdminData} />
                )}
                {tab === 'looks' && <AdminLooksOverviewPanel categories={categories} />}
                {tab === 'chat_reports' && (
                  <div className="primo-stack" data-testid="admin-chat-reports-panel">
                    {chatReports.length === 0 ? (
                      <p style={{ margin: 0 }}>
                        <FormattedMessage id="chat.adminReportsEmpty" />
                      </p>
                    ) : (
                      <div className="primo-table-wrap">
                        <table className="primo-admin-table">
                          <thead>
                            <tr>
                              <th><FormattedMessage id="onboarding.businessName" /></th>
                              <th><FormattedMessage id="chat.reportReasonCol" /></th>
                              <th><FormattedMessage id="common.status" /></th>
                              <th><FormattedMessage id="common.date" /></th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {chatReports.map((r) => (
                              <tr key={r.id} data-testid="admin-chat-report-row">
                                <td>
                                  <strong>{r.venue_name}</strong>
                                  <div style={{ fontSize: 12 }}>
                                    {r.customer_display_name} ({r.reporter_side})
                                  </div>
                                </td>
                                <td>{r.reason}</td>
                                <td>{r.status}</td>
                                <td>{formatBrusselsDateTime(r.created_at, locale)}</td>
                                <td>
                                  <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      className="primo-btn primo-btn-secondary"
                                      onClick={() => {
                                        setSelectedReportId(r.id);
                                        void fetchConversationMessages(r.conversation_id).then(setSelectedReportMsgs);
                                      }}
                                    >
                                      <FormattedMessage id="chat.openThread" />
                                    </button>
                                    {r.status === 'open' && (
                                      <>
                                        <button
                                          type="button"
                                          className="primo-btn primo-btn-primary"
                                          onClick={() =>
                                            void supabase
                                              .rpc('admin_resolve_chat_report', { p_report_id: r.id, p_status: 'reviewed' })
                                              .then(() => loadAdminData())
                                          }
                                        >
                                          <FormattedMessage id="chat.adminMarkReviewed" />
                                        </button>
                                        <button
                                          type="button"
                                          className="primo-btn primo-btn-secondary"
                                          onClick={() =>
                                            void supabase
                                              .rpc('admin_resolve_chat_report', { p_report_id: r.id, p_status: 'dismissed' })
                                              .then(() => loadAdminData())
                                          }
                                        >
                                          <FormattedMessage id="chat.adminMarkDismissed" />
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {selectedReportId && (
                      <div className="primo-chat-stream" data-testid="admin-chat-report-messages">
                        {selectedReportMsgs.map((m) => (
                          <div key={m.id} className="primo-chat-msg primo-chat-msg--them">
                            <span className="primo-chat-msg-sender">
                              {m.sender} · {m.sender_label}
                            </span>
                            <p className="primo-chat-msg-body">{m.body}</p>
                            <span className="primo-chat-msg-foot">
                              {formatBrusselsDateTime(m.created_at, locale)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </MfaGate>
          )}
        </section>
      </main>
    </div>
  );
}
