import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { isOwnerAppFlagEnabled } from '@/lib/ownerAppFlag';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { useLocale } from '@/i18n/LocaleProvider';
import type { SupportedLocale } from '@/i18n/messages';
import { formatPrimoShortCode } from '@/qr/generate';
import { PrimoHeader } from '@/components/PrimoHeader';
import { BirthDateSelect } from '@/components/BirthDateSelect';
import { InstallPrimoCard } from '@/components/pwa/InstallPrimoCard';
import { CustomerRecordsCard } from '@/components/booking/CustomerRecordsCard';
import { VenueSearchBox } from '@/components/VenueSearchBox';
import { PrimoSwitch } from '@/components/PrimoSwitch';
import { TurnstileWidget } from '@/components/TurnstileWidget';
import { isNewAccountNeedingChatTurnstile } from '@/lib/turnstile';
import { formatBrusselsDateTime } from '@/lib/datetime';
import {
  fetchMyChatConversations,
  mapChatErrorToI18nKey,
  setChatDisplayName,
  setVenueChatEmailEnabled,
  validateChatDisplayName,
  type CustomerChatOverviewItem,
} from '@/lib/chat';
import type {
  CustomerBookingRecord,
  CustomerBookingsAndOrdersResult,
  CustomerOrderRecord,
} from '@/lib/venuePublish';
import { readPushSupport, subscribePush, unsubscribePush, type PushSupport } from '@/lib/push/pushClient';
import {
  EMPTY_BIRTH_DATE_PARTS,
  parseBirthDateIso,
  validateBirthDate,
  type BirthDateParts,
} from '@/lib/birthDate';

interface FollowedVenue {
  venue_id: string;
  push_enabled: boolean;
  venues: { name: string; slug: string } | null;
}

export function ProfilePage() {
  const intl = useIntl();
  const navigate = useNavigate();
  const location = useLocation();
  const showOwnerAppLink = isOwnerAppFlagEnabled(location.search);
  const { locale, setLocale } = useLocale();
  const { user, profile, myVenues = [], loading: authLoading, refreshAuth, signOut } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [chatName, setChatName] = useState('');
  const [chatNameStatus, setChatNameStatus] = useState<string | null>(null);
  const [chatNameError, setChatNameError] = useState<string | null>(null);
  const [savingChatName, setSavingChatName] = useState(false);
  const [chatNameTurnstileToken, setChatNameTurnstileToken] = useState<string | null>(null);
  const [chatNameTurnstileResetKey, setChatNameTurnstileResetKey] = useState(0);
  const handleChatNameTurnstile = useCallback((t: string | null) => setChatNameTurnstileToken(t), []);
  const needsChatTurnstile = isNewAccountNeedingChatTurnstile(profile, myVenues.length);
  const [myChats, setMyChats] = useState<CustomerChatOverviewItem[]>([]);
  const [birthParts, setBirthParts] = useState<BirthDateParts>({ ...EMPTY_BIRTH_DATE_PARTS });
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [follows, setFollows] = useState<FollowedVenue[]>([]);
  const [myBookings, setMyBookings] = useState<CustomerBookingRecord[]>([]);
  const [myOrders, setMyOrders] = useState<CustomerOrderRecord[]>([]);
  // P10: general push switch (profiles.push_enabled) + this device's real Web Push subscription.
  const [pushSupport, setPushSupport] = useState<PushSupport | null>(null);
  const [profilePushEnabled, setProfilePushEnabled] = useState(true);
  const [pushBusy, setPushBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/login?next=/me', { replace: true });
    }
  }, [authLoading, user, navigate]);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.display_name ?? '');
      setChatName(profile.chat_display_name ?? '');
      setBirthParts(parseBirthDateIso(profile.birth_date));
      setBirthDateError(null);
    }
  }, [profile]);

  const loadAccountData = useCallback(async () => {
    if (!isSupabaseConfigured || !user) return;

    const [followsRes, pushPrefRes, recordsRes, chatRows] = await Promise.all([
      supabase
        .from('follows')
        .select('venue_id, push_enabled, venues(name, slug)')
        .eq('customer_id', user.id),
      supabase.from('profiles').select('push_enabled').eq('id', user.id).maybeSingle(),
      supabase.rpc('my_bookings_and_orders'),
      fetchMyChatConversations(),
    ]);

    setFollows((followsRes.data as unknown as FollowedVenue[] | null) ?? []);
    const rec = recordsRes?.data as CustomerBookingsAndOrdersResult | null;
    setMyBookings(Array.isArray(rec?.bookings) ? rec.bookings : []);
    setMyOrders(Array.isArray(rec?.orders) ? rec.orders : []);
    setMyChats(chatRows);
    setProfilePushEnabled((pushPrefRes.data as { push_enabled?: boolean } | null)?.push_enabled !== false);
    setPushSupport(await readPushSupport());
  }, [user]);

  useEffect(() => {
    void loadAccountData();
  }, [loadAccountData]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBirthDateError(null);

    const payload: Record<string, unknown> = {
      display_name: displayName.trim(),
      locale,
    };

    if (!profile?.birth_date_locked) {
      const check = validateBirthDate(birthParts, { required: false });
      if (!check.valid) {
        const msgId =
          check.error === 'incomplete'
            ? 'auth.birthDateIncomplete'
            : check.error === 'required'
              ? 'auth.birthDateRequired'
              : 'auth.birthDateInvalid';
        setBirthDateError(intl.formatMessage({ id: msgId }));
        return;
      }
      if (check.iso) {
        payload.birth_date = check.iso;
      }
    }

    setBusy(true);
    const { error } = await supabase.from('profiles').update(payload).eq('id', user.id);
    setBusy(false);

    if (error) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }

    await refreshAuth();
    setStatusMsg(intl.formatMessage({ id: 'me.saved' }));
  };

  const handleLocaleChange = (next: SupportedLocale) => {
    setLocale(next);
  };

  const handleToggleVenuePush = async (venueId: string, current: boolean) => {
    if (!user) return;
    const { error } = await supabase.rpc('set_venue_notifications', { p_venue_id: venueId, p_enabled: !current });
    if (!error) {
      await loadAccountData();
    }
  };

  const handleSaveChatName = async (e: FormEvent) => {
    e.preventDefault();
    setChatNameError(null);
    setChatNameStatus(null);
    const check = validateChatDisplayName(chatName);
    if (!check.valid) {
      const id =
        check.error === 'email'
          ? 'chat.nameNoEmail'
          : check.error === 'phone'
            ? 'chat.nameNoPhone'
            : check.error === 'url'
              ? 'chat.nameNoUrl'
              : 'chat.nameLengthError';
      setChatNameError(intl.formatMessage({ id }));
      return;
    }
    if (needsChatTurnstile && !chatNameTurnstileToken) {
      setChatNameError(intl.formatMessage({ id: 'turnstile.required' }));
      return;
    }
    setSavingChatName(true);
    const { error: err } = await setChatDisplayName(
      check.cleaned,
      needsChatTurnstile ? chatNameTurnstileToken : undefined,
    );
    if (needsChatTurnstile) setChatNameTurnstileResetKey((k) => k + 1);
    setSavingChatName(false);
    if (err) {
      setChatNameError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    await refreshAuth();
    setChatNameStatus(intl.formatMessage({ id: 'chat.nameSaved' }));
  };

  const handleToggleChatEmail = async (venueId: string, current: boolean) => {
    const { error: err } = await setVenueChatEmailEnabled(venueId, !current);
    if (!err) {
      await loadAccountData();
    }
  };

  const pushOn = pushSupport === 'subscribed' && profilePushEnabled;

  const handleTogglePush = async () => {
    if (!user) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setPushBusy(true);
    if (pushOn) {
      await unsubscribePush(supabase);
      await supabase.rpc('set_push_enabled', { p_enabled: false });
    } else {
      const result = await subscribePush(supabase);
      if (result === 'denied') setErrorMsg(intl.formatMessage({ id: 'push.denied' }));
      else if (result !== 'subscribed') setErrorMsg(intl.formatMessage({ id: 'push.error' }));
    }
    setPushBusy(false);
    await loadAccountData();
  };

  const handleSignOutEverywhere = async () => {
    await signOut('global');
    navigate('/login', { replace: true });
  };

  const handleExportData = async () => {
    setErrorMsg(null);
    const { data, error } = await supabase.rpc('export_my_data');
    if (error) {
      setErrorMsg(intl.formatMessage({ id: 'errors.generic' }));
      return;
    }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'primo-mijn-gegevens.json';
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg(intl.formatMessage({ id: 'me.exportDone' }));
  };

  const isPlatformAdmin = Boolean(profile?.is_admin);

  const handleDeleteAccount = async () => {
    if (isPlatformAdmin) {
      setErrorMsg(intl.formatMessage({ id: 'me.adminCannotDelete' }));
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const { data, error } = await supabase.functions.invoke<{ ok?: boolean }>('account-delete');
      setBusy(false);

      if (error || !data?.ok) {
        setConfirmDelete(false);
        setErrorMsg(intl.formatMessage({ id: 'me.deleteFailed' }));
        return;
      }

      await signOut('global');
      navigate('/', { replace: true });
    } catch {
      setBusy(false);
      setConfirmDelete(false);
      setErrorMsg(intl.formatMessage({ id: 'me.deleteFailed' }));
    }
  };

  return (
    <div className="primo-stage" data-skin="salon">
      <PrimoHeader />
      <main className="primo-shell">
        <section className="primo-card" data-testid="me-my-venues-section">
          <div className="primo-card-ribbon">
            <FormattedMessage id="me.myVenuesSection" />
          </div>
          <div className="primo-stack" style={{ gap: 14 }}>
            {myVenues.length > 0 && (
              <div className="primo-stack" style={{ gap: 12 }}>
                {myVenues.map((v) => {
                  const sectorLabel =
                    locale === 'en' && v.sector_name_en ? v.sector_name_en : v.sector_name_nl || v.business_type;
                  return (
                    <article
                      key={v.venue_id}
                      className="primo-me-venue-card"
                      data-testid="me-venue-card"
                      style={{ borderLeftColor: v.accent_color || '#E07A5F' }}
                    >
                      <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div className="primo-stack" style={{ gap: 4 }}>
                          <div className="primo-row" style={{ gap: 8, alignItems: 'center' }}>
                            <span
                              className="primo-cat-swatch"
                              style={{ backgroundColor: v.accent_color || '#E07A5F' }}
                              aria-hidden="true"
                            />
                            <strong style={{ fontSize: 17 }}>{v.name}</strong>
                          </div>
                          <span style={{ fontSize: 13, color: 'var(--primo-ink-soft)' }}>
                            {sectorLabel}
                            {v.primo_code ? (
                              <>
                                {' · '}
                                <FormattedMessage id="me.primoCodeLabel" />:{' '}
                                <code>{formatPrimoShortCode(v.primo_code)}</code>
                              </>
                            ) : null}
                          </span>
                        </div>
                        <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                          <span
                            className={
                              v.status === 'published'
                                ? 'primo-badge primo-badge--ok'
                                : v.status === 'suspended'
                                  ? 'primo-badge primo-badge--err'
                                  : 'primo-badge primo-badge--warn'
                            }
                          >
                            <FormattedMessage
                              id={
                                v.status === 'published'
                                  ? 'publish.statusOnline'
                                  : v.status === 'suspended'
                                    ? 'publish.statusSuspended'
                                    : 'publish.statusDraft'
                              }
                            />
                          </span>
                          {v.pilot_status === 'paused' && (
                            <span className="primo-badge">
                              <FormattedMessage id="admin.pilotStatusValue.paused" />
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <Link
                          to={`/studio/${v.slug}`}
                          className="primo-btn primo-btn-primary"
                          data-testid="me-open-studio"
                        >
                          <FormattedMessage id="mvp.openStudio" />
                        </Link>
                        {showOwnerAppLink && (
                          <Link
                            to={`/zaak/${v.slug}?zaak=v2`}
                            className="primo-btn primo-btn-accent"
                            data-testid="me-open-owner-app"
                          >
                            <FormattedMessage id="ownerApp.openOwnerApp" />
                          </Link>
                        )}
                        <Link
                          to={`/v/${v.slug}`}
                          className="primo-btn primo-btn-secondary"
                          data-testid="me-view-as-customer"
                        >
                          <FormattedMessage id="me.viewAsCustomer" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {follows.length > 0 && (
              <div className="primo-stack" style={{ gap: 8 }}>
                <h3 className="primo-heading" style={{ fontSize: 16, margin: 0 }}>
                  <FormattedMessage id="me.followedVenuesTitle" />
                </h3>
                <ul className="primo-list">
                  {follows.map((f) => (
                    <li key={f.venue_id} className="primo-list-item primo-notify-row">
                      <strong>{f.venues?.name ?? intl.formatMessage({ id: 'common.yourVenue' })}</strong>
                      {f.venues?.slug && (
                        <Link
                          to={`/v/${f.venues.slug}`}
                          className="primo-btn primo-btn-secondary"
                          style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                        >
                          <FormattedMessage id="search.viewVenue" />
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <VenueSearchBox />
          </div>
        </section>

        <section className="primo-card">
          <div className="primo-card-ribbon">
            <FormattedMessage id="me.title" />
          </div>
          <div className="primo-stack">
            {statusMsg && (
              <div className="primo-banner primo-banner--ok" role="status" data-testid="profile-status-banner">
                {statusMsg}
              </div>
            )}
            {errorMsg && (
              <div className="primo-banner primo-banner--err" role="alert" data-testid="profile-delete-error">
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleSaveProfile} className="primo-stack">
              <h1 className="primo-heading">
                <FormattedMessage id="me.profileSection" />
              </h1>

              <label className="primo-field">
                <FormattedMessage id="common.name" />
                <input
                  type="text"
                  className="primo-input"
                  value={displayName}
                  onChange={(ev) => setDisplayName(ev.target.value)}
                />
              </label>

              <label className="primo-field">
                <FormattedMessage id="me.language" />
                <select
                  className="primo-select"
                  value={locale}
                  onChange={(ev) => handleLocaleChange(ev.target.value as SupportedLocale)}
                >
                  <option value="nl-BE">{intl.formatMessage({ id: 'me.langNl' })}</option>
                  <option value="en">{intl.formatMessage({ id: 'me.langEn' })}</option>
                </select>
              </label>

              <BirthDateSelect
                idPrefix="profile-birthdate"
                testIdPrefix="birthdate"
                parts={birthParts}
                disabled={Boolean(profile?.birth_date_locked)}
                required={false}
                error={birthDateError}
                hint={intl.formatMessage({ id: 'auth.birthDateOptionalHint' })}
                secondaryHint={intl.formatMessage({
                  id: profile?.birth_date_locked ? 'me.birthDateLocked' : 'me.birthDateOnceHint',
                })}
                onChange={(next) => {
                  setBirthParts(next);
                  if (birthDateError) setBirthDateError(null);
                }}
              />

              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="profile-save-btn"
                disabled={busy}
              >
                <FormattedMessage id="common.save" />
              </button>
            </form>

            <form
              onSubmit={(ev) => void handleSaveChatName(ev)}
              className="primo-stack"
              style={{ paddingTop: 12, borderTop: '1.5px solid var(--primo-ink)' }}
              data-testid="me-chat-name-form"
            >
              <label className="primo-field">
                <FormattedMessage id="chat.meNameLabel" />
                <input
                  type="text"
                  className="primo-input"
                  maxLength={30}
                  data-testid="me-chat-name-input"
                  value={chatName}
                  onChange={(ev) => setChatName(ev.target.value)}
                  placeholder={intl.formatMessage({ id: 'chat.displayNamePlaceholder' })}
                />
              </label>
              <span className="primo-notify-hint">
                <FormattedMessage id="chat.displayNameHint" />
              </span>
              {chatNameError && (
                <div className="primo-banner primo-banner--err" role="alert">
                  {chatNameError}
                </div>
              )}
              {chatNameStatus && (
                <div className="primo-banner primo-banner--ok" role="status">
                  {chatNameStatus}
                </div>
              )}
              {needsChatTurnstile && (
                <TurnstileWidget
                  required
                  action="chat_display_name"
                  onToken={handleChatNameTurnstile}
                  resetKey={chatNameTurnstileResetKey}
                  testId="turnstile-me-chat-name"
                />
              )}
              <button
                type="submit"
                className="primo-btn primo-btn-secondary"
                data-testid="me-chat-name-save"
                disabled={savingChatName || (needsChatTurnstile && !chatNameTurnstileToken)}
              >
                <FormattedMessage id="chat.displayNameSave" />
              </button>
            </form>
          </div>
        </section>

        <section className="primo-card primo-card--calm primo-stack" data-testid="me-messages-card">
          <h2 className="primo-heading" style={{ margin: 0 }}>
            <FormattedMessage id="chat.myMessagesTitle" />
          </h2>
          {myChats.length === 0 ? (
            <p style={{ margin: 0, fontSize: 14, color: 'var(--primo-ink-soft)' }}>
              <FormattedMessage id="chat.myMessagesEmpty" />
            </p>
          ) : (
            <ul className="primo-chat-inbox-list">
              {myChats.map((c) => (
                <li
                  key={c.id}
                  className={`primo-chat-inbox-item${c.customer_unread > 0 ? ' is-unread' : ''}`}
                  data-testid="me-message-row"
                >
                  <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <strong>{c.venue_name}</strong>
                    <div className="primo-row" style={{ gap: 6, alignItems: 'center' }}>
                      {c.customer_unread > 0 && (
                        <span className="primo-chat-unread-dot">{c.customer_unread}</span>
                      )}
                      <span style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }}>
                        {formatBrusselsDateTime(c.last_message_at, locale)}
                      </span>
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: 13.5, color: 'var(--primo-ink-soft)' }}>
                    {c.last_message_preview}
                  </p>
                  <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                    <Link
                      to={`/v/${c.venue_slug}?chat=1&thread=${encodeURIComponent(c.id)}`}
                      className="primo-btn primo-btn-primary"
                      style={{ minHeight: 38, padding: '6px 12px', fontSize: 13.5 }}
                      data-testid="me-message-open"
                    >
                      <FormattedMessage id="chat.openThread" />
                    </Link>
                    <div className="primo-row" style={{ gap: 6, alignItems: 'center' }}>
                      <span style={{ fontSize: 12.5 }}>
                        <FormattedMessage id="chat.emailFallbackShort" />
                      </span>
                      <PrimoSwitch
                        checked={c.email_fallback_enabled}
                        testId="me-venue-chat-email-toggle"
                        venueSlug={c.venue_slug}
                        ariaLabel={intl.formatMessage({ id: 'chat.emailFallbackToggle' })}
                        onToggle={() => void handleToggleChatEmail(c.venue_id, c.email_fallback_enabled)}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <CustomerRecordsCard
          bookings={myBookings}
          orders={myOrders}
          testId="me-my-bookings"
          onChanged={loadAccountData}
        />

        <InstallPrimoCard />

        <section className="primo-card primo-card--calm primo-stack primo-notify-settings" data-testid="me-notifications">
          <h2 className="primo-heading">
            <FormattedMessage id="me.notificationsTitle" />
          </h2>
          <div className="primo-notify-row">
            <div className="primo-stack" style={{ gap: 2 }}>
              <strong data-testid="me-push-device-state">
                <FormattedMessage id={pushOn ? 'me.pushDeviceStateOn' : 'me.pushDeviceStateOff'} />
              </strong>
              <span className="primo-notify-hint">
                <FormattedMessage
                  id={
                    pushSupport === 'needs-install'
                      ? 'push.iosInstallFirst'
                      : pushSupport === 'denied'
                        ? 'push.denied'
                        : pushSupport === 'unsupported' || pushSupport === 'disabled'
                          ? 'me.pushUnavailable'
                          : 'me.pushRules'
                  }
                />
              </span>
            </div>
            {(pushSupport === 'ready' || pushSupport === 'subscribed') && (
              <PrimoSwitch
                checked={pushOn}
                disabled={pushBusy}
                testId="me-push-global-toggle"
                ariaLabel={intl.formatMessage({ id: 'me.pushThisDevice' })}
                onToggle={() => void handleTogglePush()}
              />
            )}
          </div>

          <h3 className="primo-heading" style={{ fontSize: 16, margin: '6px 0 0' }}>
            <FormattedMessage id="me.venueNotificationsTitle" />
          </h3>
          {follows.length === 0 ? (
            <p style={{ margin: 0 }}>
              <FormattedMessage id="me.noVenues" />
            </p>
          ) : (
            <ul className="primo-list">
              {follows.map((f) => {
                const venueLabel = f.venues?.name ?? intl.formatMessage({ id: 'common.yourVenue' });
                return (
                  <li key={f.venue_id} className="primo-list-item primo-notify-row">
                    <span>
                      <FormattedMessage id="me.pushForVenue" values={{ venue: venueLabel }} />
                    </span>
                    <PrimoSwitch
                      checked={f.push_enabled}
                      testId="me-venue-notify-toggle"
                      venueSlug={f.venues?.slug}
                      ariaLabel={intl.formatMessage({ id: 'me.pushForVenue' }, { venue: venueLabel })}
                      onToggle={() => void handleToggleVenuePush(f.venue_id, f.push_enabled)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="primo-card primo-card--calm primo-stack">
          <div className="primo-row">
            <button type="button" className="primo-btn primo-btn-danger" onClick={() => void handleSignOutEverywhere()}>
              <FormattedMessage id="me.signOutEverywhere" />
            </button>
          </div>
        </section>

        <section className="primo-card primo-card--calm primo-stack">
          <h2 className="primo-heading">
            <FormattedMessage id="me.dataSection" />
          </h2>
          <div className="primo-row">
            <button type="button" className="primo-btn primo-btn-secondary" onClick={() => void handleExportData()}>
              <FormattedMessage id="privacy.downloadData" />
            </button>
            {isPlatformAdmin ? (
              <div
                className="primo-banner primo-banner--warn"
                role="status"
                data-testid="profile-admin-delete-blocked"
                style={{ width: '100%' }}
              >
                <FormattedMessage id="me.adminCannotDelete" />
              </div>
            ) : !confirmDelete ? (
              <button
                type="button"
                className="primo-btn primo-btn-danger"
                data-testid="profile-delete-start"
                onClick={() => setConfirmDelete(true)}
              >
                <FormattedMessage id="privacy.deleteAccount" />
              </button>
            ) : (
              <div className="primo-stack" style={{ width: '100%' }}>
                <div className="primo-banner primo-banner--warn">
                  <FormattedMessage id="privacy.deleteConfirm" />
                </div>
                <div className="primo-row">
                  <button
                    type="button"
                    className="primo-btn primo-btn-danger"
                    data-testid="confirm-yes"
                    disabled={busy}
                    onClick={() => void handleDeleteAccount()}
                  >
                    <FormattedMessage id="me.deleteConfirmButton" />
                  </button>
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    onClick={() => setConfirmDelete(false)}
                  >
                    <FormattedMessage id="common.cancel" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
