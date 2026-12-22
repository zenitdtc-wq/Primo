import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { formatBrusselsDate, formatBrusselsDateTime } from '@/lib/datetime';
import type { SupportedLocale } from '@/i18n/messages';
import type { ResolvedClosureOccurrence, WeeklyHourDisplay } from '@/lib/openingHoursStatus';
import {
  blockChatVenue,
  CHAT_MAX_MESSAGE_LENGTH,
  deleteMyConversationSide,
  detectChatPii,
  fetchConversationMessages,
  fetchCustomerVenueConversations,
  mapChatErrorToI18nKey,
  markConversationRead,
  reportChat,
  responseBadgeBucket,
  sendChatMessage,
  setChatDisplayName,
  setConversationMuted,
  setVenueChatEmailEnabled,
  validateChatDisplayName,
  type ChatConversationRow,
  type ChatMessageRow,
  type VenueChatPublicInfo,
} from '@/lib/chat';
import { PrimoSwitch } from '@/components/PrimoSwitch';
import { TurnstileWidget } from '@/components/TurnstileWidget';

export interface CustomerChatBookingOption {
  id: string;
  start_at: string;
  service_name?: string | null;
  party_size: number;
  status: string;
}

export interface CustomerChatOrderOption {
  id: string;
  order_code: string;
  status: string;
  created_at?: string;
}

export interface CustomerChatSheetProps {
  venueId: string;
  venueName: string;
  venueSlug: string;
  phone: string | null;
  whatsapp: string | null;
  address: string;
  showAddress: boolean;
  todayStatusLabel: string;
  weeklyHours: WeeklyHourDisplay[];
  activeClosure?: ResolvedClosureOccurrence | null;
  upcomingClosures?: ResolvedClosureOccurrence[];
  canBook: boolean;
  canOrder: boolean;
  locale: SupportedLocale;
  chatInfo: VenueChatPublicInfo;
  userId: string | null;
  profileDisplayName: string;
  chatDisplayName: string | null;
  /** True for new accounts (<24h, not yet Turnstile-verified for chat). */
  needsChatTurnstile?: boolean;
  following: boolean;
  myBookings: CustomerChatBookingOption[];
  myOrders: CustomerChatOrderOption[];
  initialThreadId?: string | null;
  initialBookingId?: string | null;
  initialOrderId?: string | null;
  initialPrefill?: string;
  onRequireLogin: () => void;
  onDisplayNameSaved: (name: string) => void;
  onFollowVenue: () => Promise<void>;
  onOpenBooking?: () => void;
  onOpenOrder?: () => void;
}

type FaqTopic = 'hours' | 'vacation' | 'route' | 'booking';

export function CustomerChatSheet({
  venueId,
  venueName,
  venueSlug,
  phone,
  whatsapp,
  address,
  showAddress,
  todayStatusLabel,
  weeklyHours,
  activeClosure = null,
  upcomingClosures = [],
  canBook,
  canOrder,
  locale,
  chatInfo,
  userId,
  profileDisplayName,
  chatDisplayName,
  needsChatTurnstile = false,
  following,
  myBookings,
  myOrders,
  initialThreadId = null,
  initialBookingId = null,
  initialOrderId = null,
  initialPrefill = '',
  onRequireLogin,
  onDisplayNameSaved,
  onFollowVenue,
  onOpenBooking,
  onOpenOrder,
}: CustomerChatSheetProps) {
  const intl = useIntl();
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  const [savedName, setSavedName] = useState<string>(chatDisplayName?.trim() || '');
  const [nameInput, setNameInput] = useState<string>(() => {
    if (chatDisplayName?.trim()) return chatDisplayName.trim();
    const candidate = validateChatDisplayName(profileDisplayName || '');
    return candidate.valid ? candidate.cleaned : '';
  });
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [turnstilePending, setTurnstilePending] = useState(needsChatTurnstile);
  const [nameTurnstileToken, setNameTurnstileToken] = useState<string | null>(null);
  const [nameTurnstileResetKey, setNameTurnstileResetKey] = useState(0);
  const [msgTurnstileToken, setMsgTurnstileToken] = useState<string | null>(null);
  const [msgTurnstileResetKey, setMsgTurnstileResetKey] = useState(0);
  const handleNameTurnstile = useCallback((t: string | null) => setNameTurnstileToken(t), []);
  const handleMsgTurnstile = useCallback((t: string | null) => setMsgTurnstileToken(t), []);

  useEffect(() => {
    setTurnstilePending(needsChatTurnstile);
  }, [needsChatTurnstile]);

  const [conversations, setConversations] = useState<ChatConversationRow[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(initialThreadId);
  const [creatingNew, setCreatingNew] = useState<boolean>(
    Boolean(initialPrefill || initialBookingId || initialOrderId) && !initialThreadId,
  );
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [selectedBookingId, setSelectedBookingId] = useState<string>(initialBookingId ?? '');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(initialOrderId ?? '');
  const [activeFaq, setActiveFaq] = useState<FaqTopic | null>('hours');

  const [body, setBody] = useState<string>(initialPrefill);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [emailFallbackOn, setEmailFallbackOn] = useState(true);
  const [venueBlockedByMe, setVenueBlockedByMe] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [confirmDeleteSide, setConfirmDeleteSide] = useState(false);
  const [followOfferDismissed, setFollowOfferDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(`primo:chat-follow-dismissed:${venueId}`) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (chatDisplayName?.trim()) {
      setSavedName(chatDisplayName.trim());
    }
  }, [chatDisplayName]);

  useEffect(() => {
    if (initialPrefill) {
      setBody(initialPrefill);
      setCreatingNew(true);
    }
  }, [initialPrefill]);

  useEffect(() => {
    if (initialBookingId) {
      setSelectedBookingId(initialBookingId);
      setSelectedOrderId('');
      setCreatingNew(true);
    }
  }, [initialBookingId]);

  useEffect(() => {
    if (initialOrderId) {
      setSelectedOrderId(initialOrderId);
      setSelectedBookingId('');
      setCreatingNew(true);
    }
  }, [initialOrderId]);

  const activeBookings = useMemo(
    () => myBookings.filter((b) => b.status !== 'cancelled'),
    [myBookings],
  );
  const activeOrders = useMemo(
    () => myOrders.filter((o) => !['cancelled', 'rejected'].includes(o.status)),
    [myOrders],
  );

  // Auto-select single available booking/order in bookings_only mode
  useEffect(() => {
    if (chatInfo.mode === 'bookings_only' && !selectedBookingId && !selectedOrderId) {
      if (activeBookings.length > 0) {
        setSelectedBookingId(activeBookings[0]!.id);
      } else if (activeOrders.length > 0) {
        setSelectedOrderId(activeOrders[0]!.id);
      }
    }
  }, [chatInfo.mode, selectedBookingId, selectedOrderId, activeBookings, activeOrders]);

  const loadConversations = useCallback(async () => {
    if (!userId || !isSupabaseConfigured) return;
    setLoadingThreads(true);
    const [list, prefRes, blockRes] = await Promise.all([
      fetchCustomerVenueConversations(venueId, userId),
      supabase
        .from('chat_user_venue_prefs')
        .select('email_fallback_enabled')
        .eq('user_id', userId)
        .eq('venue_id', venueId)
        .maybeSingle(),
      supabase
        .from('chat_blocks')
        .select('id')
        .eq('venue_id', venueId)
        .eq('customer_id', userId)
        .eq('blocked_by', 'customer')
        .maybeSingle(),
    ]);
    setConversations(list);
    setEmailFallbackOn(
      (prefRes.data as { email_fallback_enabled?: boolean } | null)?.email_fallback_enabled !== false,
    );
    setVenueBlockedByMe(Boolean(blockRes.data));
    setLoadingThreads(false);

    if (initialThreadId && list.some((c) => c.id === initialThreadId)) {
      setActiveConvId(initialThreadId);
      setCreatingNew(false);
    } else if (!creatingNew && !activeConvId && list.length > 0) {
      // If opened via booking/order link, prefer matching thread if already open
      const match =
        (initialBookingId && list.find((c) => c.booking_id === initialBookingId && c.status === 'open')) ||
        (initialOrderId && list.find((c) => c.order_id === initialOrderId && c.status === 'open')) ||
        list[0];
      if (match) {
        setActiveConvId(match.id);
      }
    }
  }, [userId, venueId, initialThreadId, initialBookingId, initialOrderId, creatingNew, activeConvId]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const activeConversation = useMemo(
    () => (creatingNew ? null : conversations.find((c) => c.id === activeConvId) ?? null),
    [conversations, activeConvId, creatingNew],
  );

  const loadMessages = useCallback(async (convId: string) => {
    if (!isSupabaseConfigured) return;
    setLoadingMsgs(true);
    const rows = await fetchConversationMessages(convId);
    setMessages(rows);
    setLoadingMsgs(false);
    void markConversationRead(convId);
  }, []);

  useEffect(() => {
    if (activeConversation?.id) {
      void loadMessages(activeConversation.id);
    } else {
      setMessages([]);
    }
  }, [activeConversation?.id, loadMessages]);

  // Live Realtime updates for messages & conversation state
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return;
    const ch = supabase
      .channel(`customer-chat:${venueId}:${userId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `venue_id=eq.${venueId}` },
        () => {
          void loadConversations();
          if (activeConversation?.id) {
            void loadMessages(activeConversation.id);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations', filter: `venue_id=eq.${venueId}` },
        () => {
          void loadConversations();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [venueId, userId, activeConversation?.id, loadConversations, loadMessages]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const pii = useMemo(() => detectChatPii(body), [body]);
  const badge = useMemo(() => responseBadgeBucket(chatInfo.response_badge), [chatInfo.response_badge]);

  const hasVenueReplied = useMemo(
    () => messages.some((m) => m.sender === 'venue'),
    [messages],
  );
  const showFollowOffer =
    Boolean(userId) && !following && !followOfferDismissed && hasVenueReplied;

  const fmtDate = (ymd: string) => {
    const dt = new Date(`${ymd}T12:00:00Z`);
    return Number.isNaN(dt.getTime()) ? ymd : formatBrusselsDate(dt, locale);
  };

  const mapsUrl =
    showAddress && address.trim()
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address.trim())}`
      : null;

  // 1. Venue switched chat OFF (W23 expects /geen chat/i)
  if (chatInfo.mode === 'off') {
    return (
      <div className="primo-chat-root" data-testid="chat-off-panel">
        <div className="primo-chat-faq-card">
          <p style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>
            <FormattedMessage id="chat.modeOffNotice" values={{ venue: venueName }} />
          </p>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted, #475569)' }}>
            <FormattedMessage id="chat.modeOffHint" />
          </p>
          <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {phone && (
              <a
                href={`tel:${phone.replace(/\s+/g, '')}`}
                className="primo-btn primo-btn-primary"
                data-testid="chat-off-call"
              >
                <FormattedMessage id="hub.call" />: {phone}
              </a>
            )}
            {whatsapp && (
              <a
                href={`https://wa.me/${whatsapp.replace(/[^\d]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="primo-btn primo-btn-secondary"
              >
                <FormattedMessage id="hub.whatsapp" />
              </a>
            )}
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="primo-btn primo-btn-secondary"
              >
                <FormattedMessage id="hub.route" />
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 2. Guest gate — account required (e-mail + 6-digit code, no password)
  if (!userId) {
    return (
      <div className="primo-chat-root" data-testid="chat-login-required">
        <div className="primo-chat-faq-card">
          <h3 className="primo-heading" style={{ margin: 0, fontSize: 17 }}>
            <FormattedMessage id="chat.loginRequiredTitle" />
          </h3>
          <p style={{ margin: 0, fontSize: 14 }}>
            <FormattedMessage id="chat.loginRequiredBody" values={{ venue: venueName }} />
          </p>
          <button
            type="button"
            className="primo-btn primo-btn-primary"
            data-testid="chat-login-cta"
            onClick={onRequireLogin}
          >
            <FormattedMessage id="chat.loginCta" />
          </button>
        </div>
      </div>
    );
  }

  const handleSaveName = async (ev: FormEvent) => {
    ev.preventDefault();
    setNameError(null);
    const check = validateChatDisplayName(nameInput);
    if (!check.valid) {
      const id =
        check.error === 'email'
          ? 'chat.nameNoEmail'
          : check.error === 'phone'
            ? 'chat.nameNoPhone'
            : check.error === 'url'
              ? 'chat.nameNoUrl'
              : 'chat.nameLengthError';
      setNameError(intl.formatMessage({ id }));
      return;
    }

    if (turnstilePending && !nameTurnstileToken) {
      setNameError(intl.formatMessage({ id: 'turnstile.required' }));
      return;
    }

    setSavingName(true);
    const { data, error } = await setChatDisplayName(
      check.cleaned,
      turnstilePending ? nameTurnstileToken : undefined,
    );
    if (turnstilePending) setNameTurnstileResetKey((k) => k + 1);
    setSavingName(false);
    if (error) {
      setNameError(intl.formatMessage({ id: mapChatErrorToI18nKey(error) }));
      return;
    }
    const finalName = typeof data === 'string' ? data : check.cleaned;
    if (turnstilePending) setTurnstilePending(false);
    setSavedName(finalName);
    onDisplayNameSaved(finalName);
  };

  // 3. First-time display name prompt: "Hoe mag de zaak je noemen?"
  if (!savedName) {
    return (
      <form
        className="primo-chat-root"
        data-testid="chat-display-name-prompt"
        onSubmit={(ev) => void handleSaveName(ev)}
      >
        <div className="primo-chat-faq-card">
          <h3 className="primo-heading" style={{ margin: 0, fontSize: 17 }}>
            <FormattedMessage id="chat.displayNameQuestion" />
          </h3>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted, #475569)' }}>
            <FormattedMessage id="chat.displayNameHint" />
          </p>
          {nameError && (
            <div className="primo-banner primo-banner--err" role="alert" data-testid="chat-name-error">
              {nameError}
            </div>
          )}
          <input
            type="text"
            className="primo-input"
            data-testid="chat-display-name-input"
            maxLength={30}
            value={nameInput}
            onChange={(ev) => setNameInput(ev.target.value)}
            placeholder={intl.formatMessage({ id: 'chat.displayNamePlaceholder' })}
            aria-label={intl.formatMessage({ id: 'chat.displayNameQuestion' })}
            required
          />
          {turnstilePending && (
            <TurnstileWidget
              required
              action="chat_display_name"
              onToken={handleNameTurnstile}
              resetKey={nameTurnstileResetKey}
              testId="turnstile-chat-name"
            />
          )}
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="chat-display-name-save"
            disabled={savingName || (turnstilePending && !nameTurnstileToken)}
          >
            <FormattedMessage id="chat.displayNameSave" />
          </button>
        </div>
      </form>
    );
  }

  const handleSend = async (ev: FormEvent) => {
    ev.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || sending) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (trimmed.length > CHAT_MAX_MESSAGE_LENGTH) {
      setErrorMsg(intl.formatMessage({ id: 'chat.errTooLong' }));
      return;
    }

    const needsFirstMsgTurnstile = turnstilePending && conversations.length === 0;
    if (needsFirstMsgTurnstile && !msgTurnstileToken) {
      setErrorMsg(intl.formatMessage({ id: 'turnstile.required' }));
      return;
    }

    setSending(true);
    const { data, error } = await sendChatMessage({
      venueId,
      body: trimmed,
      conversationId: activeConversation?.id ?? null,
      bookingId: !activeConversation && selectedBookingId ? selectedBookingId : null,
      orderId: !activeConversation && selectedOrderId ? selectedOrderId : null,
      ...(needsFirstMsgTurnstile ? { turnstileToken: msgTurnstileToken } : {}),
    });
    if (needsFirstMsgTurnstile) setMsgTurnstileResetKey((k) => k + 1);
    setSending(false);

    if (error) {
      setErrorMsg(intl.formatMessage({ id: mapChatErrorToI18nKey(error) }));
      return;
    }
    if (needsFirstMsgTurnstile) {
      setTurnstilePending(false);
      onDisplayNameSaved(savedName);
    }

    setBody('');
    const result = data as { conversation_id?: string } | null;
    if (result?.conversation_id) {
      setCreatingNew(false);
      setActiveConvId(result.conversation_id);
      await loadConversations();
      await loadMessages(result.conversation_id);
    }
  };

  const handleToggleMute = async () => {
    if (!activeConversation) return;
    const { error } = await setConversationMuted(
      activeConversation.id,
      !activeConversation.customer_muted,
    );
    if (!error) {
      await loadConversations();
      setStatusMsg(
        intl.formatMessage({
          id: activeConversation.customer_muted ? 'chat.unmutedToast' : 'chat.mutedToast',
        }),
      );
    }
  };

  const handleToggleEmailFallback = async () => {
    const next = !emailFallbackOn;
    const { error } = await setVenueChatEmailEnabled(venueId, next);
    if (!error) {
      setEmailFallbackOn(next);
    }
  };

  const handleToggleBlockVenue = async () => {
    const next = !venueBlockedByMe;
    const { error } = await blockChatVenue(venueId, next);
    if (!error) {
      setVenueBlockedByMe(next);
      setStatusMsg(intl.formatMessage({ id: next ? 'chat.venueBlockedToast' : 'chat.venueUnblockedToast' }));
    }
  };

  const handleSubmitReport = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!activeConversation || reportReason.trim().length < 3) return;
    const { error } = await reportChat(activeConversation.id, reportReason.trim());
    if (error) {
      setErrorMsg(intl.formatMessage({ id: mapChatErrorToI18nKey(error) }));
      return;
    }
    setReportReason('');
    setShowReportForm(false);
    setStatusMsg(intl.formatMessage({ id: 'chat.reportSent' }));
  };

  const handleDeleteMySide = async () => {
    if (!activeConversation) return;
    const { error } = await deleteMyConversationSide(activeConversation.id);
    if (error) {
      setErrorMsg(intl.formatMessage({ id: mapChatErrorToI18nKey(error) }));
      return;
    }
    setConfirmDeleteSide(false);
    setActiveConvId(null);
    setMessages([]);
    setCreatingNew(true);
    await loadConversations();
    setStatusMsg(intl.formatMessage({ id: 'chat.deletedMySide' }));
  };

  const handleDismissFollowOffer = () => {
    setFollowOfferDismissed(true);
    try {
      window.sessionStorage.setItem(`primo:chat-follow-dismissed:${venueId}`, '1');
    } catch {
      // ignore storage quota errors
    }
  };

  const needsBookingContext =
    !activeConversation &&
    chatInfo.mode === 'bookings_only' &&
    activeBookings.length === 0 &&
    activeOrders.length === 0;

  const canCompose = !venueBlockedByMe && !needsBookingContext;

  return (
    <div className="primo-chat-root" data-testid="customer-chat-sheet" data-venue-slug={venueSlug}>
      {/* Response time badge (ONLY when >= 10 answered chats in last 30 days) */}
      {badge && (
        <span className="primo-chat-meta-pill" data-testid="chat-response-badge">
          {badge.key === 'minutes' && (
            <FormattedMessage id="chat.repliesWithinMinutes" values={{ minutes: badge.value }} />
          )}
          {badge.key === 'oneHour' && <FormattedMessage id="chat.repliesWithinHour" />}
          {badge.key === 'hours' && (
            <FormattedMessage id="chat.repliesWithinHours" values={{ hours: badge.value }} />
          )}
          {badge.key === 'oneDay' && <FormattedMessage id="chat.repliesWithinDay" />}
        </span>
      )}

      {/* Outside chat hours banner */}
      {chatInfo.hours_enabled && !chatInfo.is_within_hours && (
        <div className="primo-banner primo-banner--warn" role="status" data-testid="chat-outside-hours">
          <FormattedMessage
            id="chat.outsideHoursBanner"
            values={{ from: chatInfo.hours_from, until: chatInfo.hours_until }}
          />
        </div>
      )}

      {venueBlockedByMe && (
        <div className="primo-banner primo-banner--warn primo-row" style={{ justifyContent: 'space-between', gap: 8 }}>
          <span>
            <FormattedMessage id="chat.youBlockedVenue" values={{ venue: venueName }} />
          </span>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="chat-unblock-venue"
            onClick={() => void handleToggleBlockVenue()}
          >
            <FormattedMessage id="chat.unblock" />
          </button>
        </div>
      )}

      {/* Existing threads switcher */}
      {conversations.length > 0 && (
        <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {conversations.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              className={`primo-chat-chip${!creatingNew && activeConversation?.id === c.id ? ' is-active' : ''}`}
              aria-pressed={!creatingNew && activeConversation?.id === c.id}
              data-testid="chat-thread-tab"
              onClick={() => {
                setCreatingNew(false);
                setActiveConvId(c.id);
              }}
            >
              {c.booking_id ? (
                <FormattedMessage id="chat.threadBookingLabel" />
              ) : c.order_id ? (
                <FormattedMessage id="chat.threadOrderLabel" />
              ) : (
                <FormattedMessage id="chat.threadNumber" values={{ n: idx + 1 }} />
              )}
              {c.customer_unread > 0 ? ` (${c.customer_unread})` : ''}
            </button>
          ))}
          <button
            type="button"
            className={`primo-chat-chip${creatingNew ? ' is-active' : ''}`}
            aria-pressed={creatingNew}
            data-testid="chat-new-thread-btn"
            onClick={() => {
              setCreatingNew(true);
              setActiveConvId(null);
            }}
          >
            + <FormattedMessage id="chat.newConversation" />
          </button>
        </div>
      )}

      {/* FAQ-first section before a new conversation */}
      {(!activeConversation || creatingNew) && (
        <section className="primo-chat-faq-card" data-testid="chat-faq-first">
          <strong style={{ fontSize: 14.5 }}>
            <FormattedMessage id="chat.faqTitle" values={{ venue: venueName }} />
          </strong>
          <div className="primo-chat-faq-chips">
            <button
              type="button"
              className="primo-chat-chip"
              aria-pressed={activeFaq === 'hours'}
              data-testid="chat-faq-hours"
              onClick={() => setActiveFaq(activeFaq === 'hours' ? null : 'hours')}
            >
              <FormattedMessage id="chat.faqChipHours" />
            </button>
            <button
              type="button"
              className="primo-chat-chip"
              aria-pressed={activeFaq === 'vacation'}
              data-testid="chat-faq-vacation"
              onClick={() => setActiveFaq(activeFaq === 'vacation' ? null : 'vacation')}
            >
              <FormattedMessage id="chat.faqChipVacation" />
            </button>
            <button
              type="button"
              className="primo-chat-chip"
              aria-pressed={activeFaq === 'route'}
              data-testid="chat-faq-route"
              onClick={() => setActiveFaq(activeFaq === 'route' ? null : 'route')}
            >
              <FormattedMessage id="chat.faqChipRoute" />
            </button>
            <button
              type="button"
              className="primo-chat-chip"
              aria-pressed={activeFaq === 'booking'}
              data-testid="chat-faq-booking"
              onClick={() => setActiveFaq(activeFaq === 'booking' ? null : 'booking')}
            >
              <FormattedMessage id="chat.faqChipBooking" />
            </button>
          </div>

          {activeFaq === 'hours' && (
            <div className="primo-chat-faq-answer" data-testid="chat-faq-answer">
              <div style={{ fontWeight: 700, marginBottom: 4 }}>{todayStatusLabel}</div>
              {weeklyHours.some((d) => d.slots.length > 0) ? (
                <div className="primo-stack" style={{ gap: 2, fontSize: 13 }}>
                  {weeklyHours.map((d) => (
                    <div key={d.weekday} className="primo-row" style={{ justifyContent: 'space-between' }}>
                      <span style={{ textTransform: 'capitalize' }}>
                        <FormattedMessage id={d.dayKey} />
                      </span>
                      <span>
                        {d.slots.length > 0
                          ? d.slots.map((s) => `${s.opens}–${s.closes}`).join(', ')
                          : intl.formatMessage({ id: 'hub.closedDay' })}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <span>
                  <FormattedMessage id="hub.hoursUnknown" />
                </span>
              )}
            </div>
          )}

          {activeFaq === 'vacation' && (
            <div className="primo-chat-faq-answer" data-testid="chat-faq-answer">
              {activeClosure ? (
                <FormattedMessage
                  id="hub.vacationBanner"
                  values={{ from: fmtDate(activeClosure.dateFrom), to: fmtDate(activeClosure.dateTo) }}
                />
              ) : upcomingClosures.length > 0 ? (
                <FormattedMessage
                  id="hub.upcomingVacation"
                  values={{
                    from: fmtDate(upcomingClosures[0]!.dateFrom),
                    to: fmtDate(upcomingClosures[0]!.dateTo),
                  }}
                />
              ) : (
                <FormattedMessage id="chat.faqNoClosures" />
              )}
            </div>
          )}

          {activeFaq === 'route' && (
            <div className="primo-chat-faq-answer" data-testid="chat-faq-answer">
              {showAddress && address ? (
                <div className="primo-stack" style={{ gap: 6 }}>
                  <span>{address}</span>
                  {mapsUrl && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primo-btn primo-btn-secondary"
                      style={{ alignSelf: 'flex-start' }}
                    >
                      <FormattedMessage id="hub.route" />
                    </a>
                  )}
                </div>
              ) : (
                <FormattedMessage id="chat.faqNoAddress" />
              )}
            </div>
          )}

          {activeFaq === 'booking' && (
            <div className="primo-chat-faq-answer" data-testid="chat-faq-answer">
              <div className="primo-stack" style={{ gap: 6 }}>
                <span>
                  <FormattedMessage
                    id={canBook ? 'chat.faqBookingOpen' : canOrder ? 'chat.faqOrderOpen' : 'chat.faqContactVenue'}
                  />
                </span>
                <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  {canBook && onOpenBooking && (
                    <button type="button" className="primo-btn primo-btn-secondary" onClick={onOpenBooking}>
                      <FormattedMessage id="mvp.bookingKindTable" />
                    </button>
                  )}
                  {canOrder && onOpenOrder && (
                    <button type="button" className="primo-btn primo-btn-secondary" onClick={onOpenOrder}>
                      <FormattedMessage id="horeca.orderCollectTitle" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {canCompose && (
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              data-testid="chat-faq-continue"
              onClick={() => inputRef.current?.focus()}
            >
              <FormattedMessage id="chat.faqNotFoundCta" />
            </button>
          )}
        </section>
      )}

      {/* Bookings-only context selector or notice */}
      {!activeConversation && chatInfo.mode === 'bookings_only' && (
        needsBookingContext ? (
          <div className="primo-banner primo-banner--warn primo-stack" style={{ gap: 8 }} data-testid="chat-bookings-only-gate">
            <span>
              <FormattedMessage id="chat.bookingsOnlyNotice" values={{ venue: venueName }} />
            </span>
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {canBook && onOpenBooking && (
                <button type="button" className="primo-btn primo-btn-primary" onClick={onOpenBooking}>
                  <FormattedMessage id="mvp.bookingKindTable" />
                </button>
              )}
              {canOrder && onOpenOrder && (
                <button type="button" className="primo-btn primo-btn-secondary" onClick={onOpenOrder}>
                  <FormattedMessage id="horeca.orderCollectTitle" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <label className="primo-field">
            <FormattedMessage id="chat.selectContextLabel" />
            <select
              className="primo-select"
              data-testid="chat-context-select"
              value={selectedBookingId ? `b:${selectedBookingId}` : selectedOrderId ? `o:${selectedOrderId}` : ''}
              onChange={(ev) => {
                const v = ev.target.value;
                if (v.startsWith('b:')) {
                  setSelectedBookingId(v.slice(2));
                  setSelectedOrderId('');
                } else if (v.startsWith('o:')) {
                  setSelectedOrderId(v.slice(2));
                  setSelectedBookingId('');
                }
              }}
            >
              {activeBookings.map((b) => (
                <option key={b.id} value={`b:${b.id}`}>
                  {intl.formatMessage({ id: 'chat.threadBookingLabel' })} · {formatBrusselsDateTime(b.start_at, locale)}
                </option>
              ))}
              {activeOrders.map((o) => (
                <option key={o.id} value={`o:${o.id}`}>
                  {intl.formatMessage({ id: 'chat.threadOrderLabel' })} #{o.order_code}
                </option>
              ))}
            </select>
          </label>
        )
      )}

      {statusMsg && (
        <div className="primo-banner primo-banner--ok" role="status" data-testid="chat-status-banner">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="primo-banner primo-banner--err" role="alert" data-testid="chat-error-banner">
          {errorMsg}
        </div>
      )}

      {/* Active thread messages */}
      {activeConversation && (
        <>
          <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--p-muted, #475569)' }}>
              <FormattedMessage id="chat.chattingAs" values={{ name: savedName }} />
              {activeConversation.status === 'closed' ? ` · ${intl.formatMessage({ id: 'chat.statusClosed' })}` : ''}
            </span>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
              data-testid="chat-options-toggle"
              onClick={() => setShowActions((v) => !v)}
            >
              <FormattedMessage id="chat.options" />
            </button>
          </div>

          {showActions && (
            <div className="primo-chat-faq-card" data-testid="chat-options-panel">
              <div className="primo-notify-row">
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                  <FormattedMessage id="chat.muteThread" />
                </span>
                <PrimoSwitch
                  checked={activeConversation.customer_muted}
                  onToggle={() => void handleToggleMute()}
                  testId="chat-mute-toggle"
                  ariaLabel={intl.formatMessage({ id: 'chat.muteThread' })}
                />
              </div>
              <div className="primo-notify-row">
                <span style={{ fontSize: 13.5, fontWeight: 600 }}>
                  <FormattedMessage id="chat.emailFallbackToggle" />
                </span>
                <PrimoSwitch
                  checked={emailFallbackOn}
                  onToggle={() => void handleToggleEmailFallback()}
                  testId="chat-email-fallback-toggle"
                  ariaLabel={intl.formatMessage({ id: 'chat.emailFallbackToggle' })}
                />
              </div>
              <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="chat-block-venue-btn"
                  onClick={() => void handleToggleBlockVenue()}
                >
                  <FormattedMessage id={venueBlockedByMe ? 'chat.unblockVenue' : 'chat.blockVenue'} />
                </button>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="chat-report-open"
                  onClick={() => setShowReportForm((v) => !v)}
                >
                  <FormattedMessage id="chat.reportBtn" />
                </button>
                {!confirmDeleteSide ? (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    data-testid="chat-delete-side-btn"
                    onClick={() => setConfirmDeleteSide(true)}
                  >
                    <FormattedMessage id="chat.deleteMySide" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primo-btn primo-btn-primary"
                    data-testid="chat-delete-side-confirm"
                    onClick={() => void handleDeleteMySide()}
                  >
                    <FormattedMessage id="chat.deleteMySideConfirm" />
                  </button>
                )}
              </div>

              {showReportForm && (
                <form className="primo-stack" style={{ gap: 8 }} onSubmit={(ev) => void handleSubmitReport(ev)}>
                  <textarea
                    className="primo-chat-textarea"
                    rows={2}
                    maxLength={300}
                    data-testid="chat-report-reason"
                    value={reportReason}
                    onChange={(ev) => setReportReason(ev.target.value)}
                    placeholder={intl.formatMessage({ id: 'chat.reportPlaceholder' })}
                    required
                  />
                  <button
                    type="submit"
                    className="primo-btn primo-btn-primary"
                    data-testid="chat-report-submit"
                  >
                    <FormattedMessage id="chat.reportSubmit" />
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="primo-chat-stream" data-testid="chat-message-list" aria-live="polite">
            {loadingThreads || loadingMsgs ? (
              <span style={{ fontSize: 13.5, color: 'var(--p-muted)' }}>
                <FormattedMessage id="common.loading" />
              </span>
            ) : messages.length === 0 ? (
              <span style={{ fontSize: 13.5, color: 'var(--p-muted)' }}>
                <FormattedMessage id="chat.emptyThread" />
              </span>
            ) : (
              messages.map((m) => {
                const isMe = m.sender === 'customer';
                const isAuto = m.sender === 'auto_reply';
                return (
                  <div
                    key={m.id}
                    className={`primo-chat-msg ${isMe ? 'primo-chat-msg--me' : isAuto ? 'primo-chat-msg--auto' : 'primo-chat-msg--them'}`}
                    data-testid={isAuto ? 'chat-msg-auto' : isMe ? 'chat-msg-me' : 'chat-msg-them'}
                  >
                    {!isMe && (
                      <span className="primo-chat-msg-sender">
                        {m.sender_label || venueName}
                        {isAuto ? ` · ${intl.formatMessage({ id: 'chat.autoReplyBadge' })}` : ''}
                      </span>
                    )}
                    <p className="primo-chat-msg-body">{m.body}</p>
                    <span className="primo-chat-msg-foot">
                      <span>{formatBrusselsDateTime(m.created_at, locale)}</span>
                      {isMe && (
                        <span aria-label={intl.formatMessage({ id: m.read_at ? 'chat.read' : 'chat.sent' })}>
                          {m.read_at ? '✓✓' : '✓'}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={streamEndRef} />
          </div>

          {/* Decision (3): after first venue reply, offer ONCE to follow (never auto-follow!) */}
          {showFollowOffer && (
            <div className="primo-chat-follow-offer" data-testid="chat-follow-offer">
              <strong style={{ fontSize: 14 }}>
                <FormattedMessage id="chat.followOfferText" values={{ venue: venueName }} />
              </strong>
              <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primo-btn primo-btn-primary"
                  data-testid="chat-follow-offer-accept"
                  onClick={() => {
                    void onFollowVenue();
                    handleDismissFollowOffer();
                  }}
                >
                  <FormattedMessage id="hub.follow" />
                </button>
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  data-testid="chat-follow-offer-dismiss"
                  onClick={handleDismissFollowOffer}
                >
                  <FormattedMessage id="chat.followOfferNo" />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Sticky composer (always reachable at 320px/390px, no attachments in v1) */}
      {canCompose && (
        <form
          className="primo-chat-composer primo-chat-composer--sticky"
          data-testid="chat-composer"
          onSubmit={(ev) => void handleSend(ev)}
        >
          {pii.hasPii && (
            <div className="primo-banner primo-banner--warn" role="status" style={{ padding: '6px 10px', fontSize: 12.5 }} data-testid="chat-pii-warning">
              <FormattedMessage id="chat.piiWarning" />
            </div>
          )}
          {turnstilePending && conversations.length === 0 && (
            <TurnstileWidget
              required
              action="chat_first_message"
              onToken={handleMsgTurnstile}
              resetKey={msgTurnstileResetKey}
              testId="turnstile-chat-message"
            />
          )}
          <div className="primo-chat-composer-row">
            <textarea
              ref={inputRef}
              className="primo-chat-textarea"
              data-testid="chat-input"
              rows={2}
              maxLength={CHAT_MAX_MESSAGE_LENGTH}
              value={body}
              onChange={(ev) => setBody(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'chat.inputPlaceholder' })}
              aria-label={intl.formatMessage({ id: 'chat.inputLabel' })}
            />
            <button
              type="submit"
              className="primo-btn primo-btn-primary primo-chat-send-btn"
              data-testid="chat-send"
              disabled={
                sending ||
                body.trim().length === 0 ||
                (turnstilePending && conversations.length === 0 && !msgTurnstileToken)
              }
            >
              <FormattedMessage id="chat.send" />
            </button>
          </div>
          <div className="primo-chat-composer-meta">
            <span>
              <FormattedMessage id="chat.noAttachmentsHint" />
            </span>
            <span>
              {body.length}/{CHAT_MAX_MESSAGE_LENGTH}
            </span>
          </div>
        </form>
      )}
    </div>
  );
}
