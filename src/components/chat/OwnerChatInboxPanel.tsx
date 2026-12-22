import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { formatBrusselsDateTime } from '@/lib/datetime';
import type { SupportedLocale } from '@/i18n/messages';
import {
  assignConversation,
  blockChatCustomer,
  CHAT_MAX_MESSAGE_LENGTH,
  clearConversationOwnerFlag,
  detectChatPii,
  fetchConversationMessages,
  fetchVenueChatEligibleCustomers,
  fetchVenueConversations,
  flagConversationForOwner,
  mapChatErrorToI18nKey,
  markConversationRead,
  reportChat,
  sendChatMessage,
  updateConversationStatus,
  venueStartConversation,
  type ChatConversationRow,
  type ChatEligibleCustomer,
  type ChatMessageRow,
  type VenueChatSettings,
} from '@/lib/chat';

export interface OwnerChatStaffOption {
  user_id: string;
  role: 'owner' | 'staff' | 'viewer' | string;
  display_name: string;
  active: boolean;
}

export interface OwnerChatInboxPanelProps {
  venueId: string;
  venueName: string;
  role: 'owner' | 'staff' | 'viewer' | string;
  locale: SupportedLocale;
  staffList: OwnerChatStaffOption[];
  chatSettings: VenueChatSettings;
  initialThreadId?: string | null;
  onUnreadCountChange?: (count: number) => void;
}

export function OwnerChatInboxPanel({
  venueId,
  venueName,
  role,
  locale,
  staffList,
  chatSettings,
  initialThreadId = null,
  onUnreadCountChange,
}: OwnerChatInboxPanelProps) {
  const intl = useIntl();
  const isOwner = role === 'owner';
  const canWrite = role === 'owner' || role === 'staff';
  const streamEndRef = useRef<HTMLDivElement | null>(null);

  const [filter, setFilter] = useState<'open' | 'closed'>('open');
  const [conversations, setConversations] = useState<ChatConversationRow[]>([]);
  const [blockedCustomerIds, setBlockedCustomerIds] = useState<Set<string>>(() => new Set());
  const [selectedId, setSelectedId] = useState<string | null>(initialThreadId);
  const [messages, setMessages] = useState<ChatMessageRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  const [replyBody, setReplyBody] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Staff "report to owner" inline form
  const [showFlagForm, setShowFlagForm] = useState(false);
  const [flagNote, setFlagNote] = useState('');

  // Report to platform admin inline form
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('');

  // Venue-initiated new chat
  const [showNewChat, setShowNewChat] = useState(false);
  const [eligibleCustomers, setEligibleCustomers] = useState<ChatEligibleCustomer[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [newChatBody, setNewChatBody] = useState('');

  const loadInbox = useCallback(async () => {
    if (!isSupabaseConfigured || !venueId) return;
    setLoading(true);
    const [list, blocksRes] = await Promise.all([
      fetchVenueConversations(venueId),
      supabase
        .from('chat_blocks')
        .select('customer_id')
        .eq('venue_id', venueId)
        .eq('blocked_by', 'venue'),
    ]);
    setConversations(list);
    const blocked = new Set<string>(
      ((blocksRes.data as Array<{ customer_id: string }> | null) ?? []).map((b) => b.customer_id),
    );
    setBlockedCustomerIds(blocked);
    const unreadTotal = list.reduce((sum, c) => sum + (c.status === 'open' ? c.venue_unread : 0), 0);
    onUnreadCountChange?.(unreadTotal);
    setLoading(false);
  }, [venueId, onUnreadCountChange]);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    if (initialThreadId) {
      setSelectedId(initialThreadId);
    }
  }, [initialThreadId]);

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  const loadMessages = useCallback(
    async (convId: string) => {
      if (!isSupabaseConfigured) return;
      setLoadingMsgs(true);
      const rows = await fetchConversationMessages(convId);
      setMessages(rows);
      setLoadingMsgs(false);
      if (canWrite) {
        void markConversationRead(convId).then(() => {
          void loadInbox();
        });
      }
    },
    [canWrite, loadInbox],
  );

  useEffect(() => {
    if (selectedConversation?.id) {
      void loadMessages(selectedConversation.id);
    } else {
      setMessages([]);
    }
  }, [selectedConversation?.id, loadMessages]);

  // Live Realtime updates for venue inbox & open thread
  useEffect(() => {
    if (!venueId || !isSupabaseConfigured) return;
    const ch = supabase
      .channel(`owner-chat:${venueId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `venue_id=eq.${venueId}` },
        () => {
          void loadInbox();
          if (selectedConversation?.id) {
            void loadMessages(selectedConversation.id);
          }
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'conversations', filter: `venue_id=eq.${venueId}` },
        () => {
          void loadInbox();
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [venueId, selectedConversation?.id, loadInbox, loadMessages]);

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const filteredConversations = useMemo(
    () => conversations.filter((c) => c.status === filter),
    [conversations, filter],
  );

  const assignableStaff = useMemo(
    () => staffList.filter((s) => s.active && (s.role === 'owner' || s.role === 'staff')),
    [staffList],
  );

  const staffNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of staffList) {
      map.set(s.user_id, s.display_name?.trim() || venueName);
    }
    return map;
  }, [staffList, venueName]);

  const pii = useMemo(() => detectChatPii(replyBody), [replyBody]);

  const handleOpenNewChat = async () => {
    setShowNewChat((prev) => !prev);
    if (!showNewChat && canWrite) {
      const list = await fetchVenueChatEligibleCustomers(venueId);
      setEligibleCustomers(list);
      if (list.length > 0 && !selectedCustomerId) {
        setSelectedCustomerId(list[0]!.customer_id);
      }
    }
  };

  const handleStartNewChat = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!canWrite || !selectedCustomerId || !newChatBody.trim()) return;
    setSending(true);
    setError(null);
    setFeedback(null);
    const chosen = eligibleCustomers.find((c) => c.customer_id === selectedCustomerId);
    const { data, error: err } = await venueStartConversation({
      venueId,
      customerId: selectedCustomerId,
      body: newChatBody.trim(),
      bookingId: chosen?.booking_id ?? null,
      orderId: chosen?.order_id ?? null,
    });
    setSending(false);
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    setNewChatBody('');
    setShowNewChat(false);
    const res = data as { conversation_id?: string } | null;
    await loadInbox();
    if (res?.conversation_id) {
      setFilter('open');
      setSelectedId(res.conversation_id);
    }
  };

  const handleSendReply = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!canWrite || !selectedConversation || !replyBody.trim() || sending) return;
    setSending(true);
    setError(null);
    setFeedback(null);
    const { error: err } = await sendChatMessage({
      venueId,
      conversationId: selectedConversation.id,
      body: replyBody.trim(),
    });
    setSending(false);
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    setReplyBody('');
    await loadMessages(selectedConversation.id);
    await loadInbox();
  };

  const handleToggleStatus = async () => {
    if (!canWrite || !selectedConversation) return;
    const next = selectedConversation.status === 'open' ? 'closed' : 'open';
    const { error: err } = await updateConversationStatus(selectedConversation.id, next);
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    setFeedback(
      intl.formatMessage({ id: next === 'closed' ? 'chat.closedToast' : 'chat.reopenedToast' }),
    );
    await loadInbox();
  };

  const handleAssign = async (staffUserId: string) => {
    if (!canWrite || !selectedConversation) return;
    const { error: err } = await assignConversation(
      selectedConversation.id,
      staffUserId || null,
    );
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    await loadInbox();
  };

  const handleFlagForOwner = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!canWrite || !selectedConversation) return;
    const { error: err } = await flagConversationForOwner(selectedConversation.id, flagNote.trim());
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    setFlagNote('');
    setShowFlagForm(false);
    setFeedback(intl.formatMessage({ id: 'chat.flaggedForOwnerToast' }));
    await loadInbox();
  };

  const handleClearOwnerFlag = async () => {
    if (!isOwner || !selectedConversation) return;
    const { error: err } = await clearConversationOwnerFlag(selectedConversation.id);
    if (!err) {
      await loadInbox();
    }
  };

  const handleToggleBlockCustomer = async () => {
    if (!isOwner || !selectedConversation) return;
    const currentlyBlocked = blockedCustomerIds.has(selectedConversation.customer_id);
    const { error: err } = await blockChatCustomer(
      venueId,
      selectedConversation.customer_id,
      !currentlyBlocked,
    );
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    setFeedback(
      intl.formatMessage({
        id: !currentlyBlocked ? 'chat.customerBlockedToast' : 'chat.customerUnblockedToast',
      }),
    );
    await loadInbox();
  };

  const handleSubmitReport = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!selectedConversation || reportReason.trim().length < 3) return;
    const { error: err } = await reportChat(selectedConversation.id, reportReason.trim());
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    setReportReason('');
    setShowReportForm(false);
    setFeedback(intl.formatMessage({ id: 'chat.reportSent' }));
  };

  const isSelectedBlocked = selectedConversation
    ? blockedCustomerIds.has(selectedConversation.customer_id)
    : false;

  return (
    <div className="primo-chat-root" data-testid="owner-chat-inbox">
      {!canWrite && (
        <div className="primo-banner primo-banner--warn" role="status" data-testid="owner-chat-readonly-banner">
          <FormattedMessage id="chat.viewerReadOnly" />
        </div>
      )}

      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status" data-testid="owner-chat-feedback">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert" data-testid="owner-chat-error">
          {error}
        </div>
      )}

      {!selectedConversation ? (
        <>
          <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div className="primo-row" style={{ gap: 6 }}>
              <button
                type="button"
                className={`primo-chat-chip${filter === 'open' ? ' is-active' : ''}`}
                aria-pressed={filter === 'open'}
                data-testid="owner-chat-filter-open"
                onClick={() => setFilter('open')}
              >
                <FormattedMessage id="chat.statusOpen" /> ({conversations.filter((c) => c.status === 'open').length})
              </button>
              <button
                type="button"
                className={`primo-chat-chip${filter === 'closed' ? ' is-active' : ''}`}
                aria-pressed={filter === 'closed'}
                data-testid="owner-chat-filter-closed"
                onClick={() => setFilter('closed')}
              >
                <FormattedMessage id="chat.statusClosed" /> ({conversations.filter((c) => c.status === 'closed').length})
              </button>
            </div>
            {canWrite && (
              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                data-testid="owner-chat-new-btn"
                onClick={() => void handleOpenNewChat()}
              >
                + <FormattedMessage id="chat.newConversation" />
              </button>
            )}
          </div>

          {showNewChat && canWrite && (
            <form className="primo-chat-faq-card" onSubmit={(ev) => void handleStartNewChat(ev)} data-testid="owner-chat-new-form">
              <strong style={{ fontSize: 14 }}>
                <FormattedMessage id="chat.startCustomerChatTitle" />
              </strong>
              {eligibleCustomers.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13.5, color: 'var(--p-muted)' }}>
                  <FormattedMessage id="chat.noEligibleCustomers" />
                </p>
              ) : (
                <>
                  <select
                    className="primo-select"
                    data-testid="owner-chat-eligible-select"
                    value={selectedCustomerId}
                    onChange={(ev) => setSelectedCustomerId(ev.target.value)}
                  >
                    {eligibleCustomers.map((c) => (
                      <option key={c.customer_id} value={c.customer_id}>
                        {c.display_name} (
                        {intl.formatMessage({
                          id:
                            c.reason === 'booking'
                              ? 'chat.eligibleBooking'
                              : c.reason === 'order'
                                ? 'chat.eligibleOrder'
                                : 'chat.eligibleConsent',
                        })}
                        )
                      </option>
                    ))}
                  </select>
                  <textarea
                    className="primo-chat-textarea"
                    rows={2}
                    maxLength={CHAT_MAX_MESSAGE_LENGTH}
                    data-testid="owner-chat-new-body"
                    value={newChatBody}
                    onChange={(ev) => setNewChatBody(ev.target.value)}
                    placeholder={intl.formatMessage({ id: 'chat.replyPlaceholder' })}
                    required
                  />
                  <button
                    type="submit"
                    className="primo-btn primo-btn-primary"
                    data-testid="owner-chat-new-send"
                    disabled={sending || newChatBody.trim().length === 0}
                  >
                    <FormattedMessage id="chat.send" />
                  </button>
                </>
              )}
            </form>
          )}

          {loading ? (
            <p style={{ margin: 0, fontSize: 14, color: 'var(--p-muted)' }}>
              <FormattedMessage id="common.loading" />
            </p>
          ) : filteredConversations.length === 0 ? (
            <div className="primo-chat-faq-card" data-testid="owner-chat-empty">
              <p style={{ margin: 0, fontSize: 14 }}>
                <FormattedMessage
                  id={filter === 'open' ? 'chat.ownerEmptyOpen' : 'chat.ownerEmptyClosed'}
                />
              </p>
            </div>
          ) : (
            <ul className="primo-chat-inbox-list">
              {filteredConversations.map((c) => {
                const flagged = Boolean(c.flagged_for_owner_at);
                const blocked = blockedCustomerIds.has(c.customer_id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      className={`primo-chat-inbox-item${c.venue_unread > 0 ? ' is-unread' : ''}${flagged ? ' is-flagged' : ''}`}
                      data-testid="owner-chat-row"
                      onClick={() => setSelectedId(c.id)}
                    >
                      <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <strong>{c.customer_display_name || intl.formatMessage({ id: 'chat.customerFallback' })}</strong>
                        <div className="primo-row" style={{ gap: 6, alignItems: 'center' }}>
                          {flagged && (
                            <span className="primo-badge primo-badge--err">
                              <FormattedMessage id="chat.flaggedBadge" />
                            </span>
                          )}
                          {blocked && (
                            <span className="primo-badge">
                              <FormattedMessage id="chat.blockedBadge" />
                            </span>
                          )}
                          {c.venue_unread > 0 && (
                            <span className="primo-chat-unread-dot">{c.venue_unread}</span>
                          )}
                          <span style={{ fontSize: 12, color: 'var(--primo-ink-soft)' }}>
                            {formatBrusselsDateTime(c.last_message_at, locale)}
                          </span>
                        </div>
                      </div>
                      <span style={{ fontSize: 13.5, color: 'var(--primo-ink-soft)' }}>
                        {c.last_message_preview}
                      </span>
                      <div className="primo-row" style={{ gap: 6, flexWrap: 'wrap', fontSize: 12 }}>
                        {c.booking_id && (
                          <span className="primo-badge primo-badge--ok">
                            <FormattedMessage id="chat.threadBookingLabel" />
                          </span>
                        )}
                        {c.order_id && (
                          <span className="primo-badge primo-badge--warn">
                            <FormattedMessage id="chat.threadOrderLabel" />
                          </span>
                        )}
                        {c.assigned_staff_user_id && (
                          <span className="primo-badge">
                            {staffNameById.get(c.assigned_staff_user_id) ?? venueName}
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <>
          {/* Thread header */}
          <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="primo-btn primo-btn-secondary"
              style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
              data-testid="owner-chat-back"
              onClick={() => {
                setSelectedId(null);
                setShowFlagForm(false);
                setShowReportForm(false);
              }}
            >
              ← <FormattedMessage id="chat.backToInbox" />
            </button>
            <strong style={{ fontSize: 15.5 }} data-testid="owner-chat-customer-name">
              {selectedConversation.customer_display_name || intl.formatMessage({ id: 'chat.customerFallback' })}
            </strong>
          </div>

          {selectedConversation.flagged_for_owner_at && (
            <div className="primo-banner primo-banner--err primo-stack" style={{ gap: 6 }} data-testid="owner-chat-flagged-banner">
              <strong>
                <FormattedMessage id="chat.flaggedForOwnerBanner" />
              </strong>
              {selectedConversation.flagged_for_owner_note && (
                <span style={{ fontSize: 13.5 }}>{selectedConversation.flagged_for_owner_note}</span>
              )}
              {isOwner && (
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  style={{ alignSelf: 'flex-start', minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
                  data-testid="owner-chat-clear-flag"
                  onClick={() => void handleClearOwnerFlag()}
                >
                  <FormattedMessage id="chat.clearFlag" />
                </button>
              )}
            </div>
          )}

          {/* Controls row (role-gated) */}
          {canWrite && (
            <div className="primo-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="primo-select"
                style={{ width: 'auto', minHeight: 38, padding: '4px 10px', fontSize: 13 }}
                data-testid="owner-chat-assign"
                aria-label={intl.formatMessage({ id: 'chat.assignTo' })}
                value={selectedConversation.assigned_staff_user_id ?? ''}
                onChange={(ev) => void handleAssign(ev.target.value)}
              >
                <option value="">{intl.formatMessage({ id: 'chat.unassigned' })}</option>
                {assignableStaff.map((s) => (
                  <option key={s.user_id} value={s.user_id}>
                    {s.display_name?.trim() || venueName}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                data-testid="owner-chat-close"
                onClick={() => void handleToggleStatus()}
              >
                <FormattedMessage
                  id={selectedConversation.status === 'open' ? 'chat.closeThread' : 'chat.reopenThread'}
                />
              </button>

              {!isOwner && (
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                  data-testid="owner-chat-flag-btn"
                  onClick={() => setShowFlagForm((v) => !v)}
                >
                  <FormattedMessage id="chat.flagForOwnerBtn" />
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  className="primo-btn primo-btn-secondary"
                  style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                  data-testid="owner-chat-block-btn"
                  onClick={() => void handleToggleBlockCustomer()}
                >
                  <FormattedMessage
                    id={isSelectedBlocked ? 'chat.unblockCustomer' : 'chat.blockCustomer'}
                  />
                </button>
              )}

              <button
                type="button"
                className="primo-btn primo-btn-secondary"
                style={{ minHeight: 38, padding: '6px 12px', fontSize: 13 }}
                data-testid="owner-chat-report-btn"
                onClick={() => setShowReportForm((v) => !v)}
              >
                <FormattedMessage id="chat.reportBtn" />
              </button>
            </div>
          )}

          {showFlagForm && canWrite && !isOwner && (
            <form className="primo-chat-faq-card" onSubmit={(ev) => void handleFlagForOwner(ev)}>
              <strong style={{ fontSize: 13.5 }}>
                <FormattedMessage id="chat.flagForOwnerTitle" />
              </strong>
              <input
                type="text"
                className="primo-input"
                maxLength={200}
                data-testid="owner-chat-flag-note"
                value={flagNote}
                onChange={(ev) => setFlagNote(ev.target.value)}
                placeholder={intl.formatMessage({ id: 'chat.flagForOwnerPlaceholder' })}
              />
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="owner-chat-flag-submit"
              >
                <FormattedMessage id="chat.flagForOwnerSubmit" />
              </button>
            </form>
          )}

          {showReportForm && (
            <form className="primo-chat-faq-card" onSubmit={(ev) => void handleSubmitReport(ev)}>
              <textarea
                className="primo-chat-textarea"
                rows={2}
                maxLength={300}
                data-testid="owner-chat-report-reason"
                value={reportReason}
                onChange={(ev) => setReportReason(ev.target.value)}
                placeholder={intl.formatMessage({ id: 'chat.reportPlaceholder' })}
                required
              />
              <button
                type="submit"
                className="primo-btn primo-btn-primary"
                data-testid="owner-chat-report-submit"
              >
                <FormattedMessage id="chat.reportSubmit" />
              </button>
            </form>
          )}

          {/* Message stream */}
          <div className="primo-chat-stream" data-testid="owner-chat-messages" aria-live="polite">
            {loadingMsgs ? (
              <span style={{ fontSize: 13.5, color: 'var(--p-muted)' }}>
                <FormattedMessage id="common.loading" />
              </span>
            ) : messages.length === 0 ? (
              <span style={{ fontSize: 13.5, color: 'var(--p-muted)' }}>
                <FormattedMessage id="chat.emptyThread" />
              </span>
            ) : (
              messages.map((m) => {
                const isVenue = m.sender === 'venue';
                const isAuto = m.sender === 'auto_reply';
                return (
                  <div
                    key={m.id}
                    className={`primo-chat-msg ${isVenue ? 'primo-chat-msg--me' : isAuto ? 'primo-chat-msg--auto' : 'primo-chat-msg--them'}`}
                    data-testid={isVenue ? 'owner-chat-msg-venue' : isAuto ? 'owner-chat-msg-auto' : 'owner-chat-msg-customer'}
                  >
                    <span className="primo-chat-msg-sender">
                      {m.sender_label || (isVenue ? venueName : selectedConversation.customer_display_name)}
                      {isAuto ? ` · ${intl.formatMessage({ id: 'chat.autoReplyBadge' })}` : ''}
                    </span>
                    <p className="primo-chat-msg-body">{m.body}</p>
                    <span className="primo-chat-msg-foot">
                      <span>{formatBrusselsDateTime(m.created_at, locale)}</span>
                      {isVenue && <span>{m.read_at ? '✓✓' : '✓'}</span>}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={streamEndRef} />
          </div>

          {/* Quick replies strip */}
          {canWrite && !isSelectedBlocked && chatSettings.quick_replies.length > 0 && (
            <div className="primo-chat-faq-chips">
              {chatSettings.quick_replies.map((qr, idx) => (
                <button
                  key={`${idx}-${qr}`}
                  type="button"
                  className="primo-chat-chip"
                  data-testid="owner-chat-quick-reply"
                  onClick={() => setReplyBody((prev) => (prev ? `${prev} ${qr}` : qr).slice(0, CHAT_MAX_MESSAGE_LENGTH))}
                >
                  {qr}
                </button>
              ))}
            </div>
          )}

          {/* Sticky composer (owner + staff only; hidden for viewer or blocked customer) */}
          {canWrite && !isSelectedBlocked && (
            <form
              className="primo-chat-composer primo-chat-composer--sticky"
              data-testid="owner-chat-composer"
              onSubmit={(ev) => void handleSendReply(ev)}
            >
              {pii.hasPii && (
                <div className="primo-banner primo-banner--warn" role="status" style={{ padding: '6px 10px', fontSize: 12.5 }}>
                  <FormattedMessage id="chat.piiWarning" />
                </div>
              )}
              <div className="primo-chat-composer-row">
                <textarea
                  className="primo-chat-textarea"
                  rows={2}
                  maxLength={CHAT_MAX_MESSAGE_LENGTH}
                  data-testid="owner-chat-input"
                  value={replyBody}
                  onChange={(ev) => setReplyBody(ev.target.value)}
                  placeholder={intl.formatMessage({ id: 'chat.replyPlaceholder' })}
                  aria-label={intl.formatMessage({ id: 'chat.replyPlaceholder' })}
                />
                <button
                  type="submit"
                  className="primo-btn primo-btn-primary primo-chat-send-btn"
                  data-testid="owner-chat-send"
                  disabled={sending || replyBody.trim().length === 0}
                >
                  <FormattedMessage id="chat.send" />
                </button>
              </div>
              <div className="primo-chat-composer-meta">
                <span>
                  <FormattedMessage id="chat.noAttachmentsHint" />
                </span>
                <span>
                  {replyBody.length}/{CHAT_MAX_MESSAGE_LENGTH}
                </span>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
