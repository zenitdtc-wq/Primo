import { FormattedMessage } from 'react-intl';
import { formatBrusselsDateTime } from '@/lib/datetime';
import type { SupportedLocale } from '@/i18n/messages';

export interface HubNotificationRow {
  id: string;
  template: string;
  payload: Record<string, unknown> | null;
  created_at: string;
  /** P10: one source of truth for the bell and the app-icon badge (null = unread). */
  read_at?: string | null;
}

export interface HubInboxSheetProps {
  isLoggedIn: boolean;
  following: boolean;
  locale: SupportedLocale;
  notifications: HubNotificationRow[];
  onMarkAllRead: () => void;
  onToggleFollow: () => void;
  /** P10: tap on a "new post" item opens that post on the venue page. */
  onOpenPost?: (postId: string) => void;
  /** P15: tap on a chat notification opens that conversation. */
  onOpenChat?: (conversationId: string) => void;
  /** P10: one tap "Stil voor deze zaak" (customer side only). */
  onMuteVenue?: () => void;
  venueMuted?: boolean;
  venueName?: string;
}

function resolveNotificationText(row: HubNotificationRow): string {
  const payload = row.payload ?? {};
  for (const key of ['message', 'title', 'body', 'text']) {
    const val = payload[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return row.template;
}

function postIdOf(row: HubNotificationRow): string | null {
  if (row.template !== 'post.published') return null;
  const id = row.payload?.post_id;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

function conversationIdOf(row: HubNotificationRow): string | null {
  if (
    row.template !== 'chat.message_for_customer' &&
    row.template !== 'chat.message_for_venue' &&
    row.template !== 'chat.flagged_for_owner'
  ) {
    return null;
  }
  const id = row.payload?.conversation_id;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

/**
 * Calm notification inbox opened from the header bell ([data-testid="inbox-bell"]).
 */
export function HubInboxSheet({
  isLoggedIn,
  following,
  locale,
  notifications,
  onMarkAllRead,
  onToggleFollow,
  onOpenPost,
  onOpenChat,
  onMuteVenue,
  venueMuted = false,
  venueName = '',
}: HubInboxSheetProps) {
  if (!isLoggedIn) {
    return (
      <div className="primo-stack" data-testid="hub-inbox-list">
        <p style={{ margin: 0, fontSize: 14 }}>
          <FormattedMessage id="hub.notificationsGuest" />
        </p>
        <button
          type="button"
          className="primo-btn primo-btn-primary"
          onClick={onToggleFollow}
        >
          <FormattedMessage id="hub.follow" />
        </button>
      </div>
    );
  }

  const hasPostItems = notifications.some((n) => n.template === 'post.published');

  return (
    <div className="primo-stack" data-testid="hub-inbox-list">
      {notifications.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--p-muted)', fontSize: 14 }}>
          <FormattedMessage id="hub.notificationsEmpty" />
        </p>
      ) : (
        <>
          <ul className="primo-list">
            {notifications.map((item) => {
              const unread = !item.read_at;
              const postId = postIdOf(item);
              const convId = conversationIdOf(item);
              return (
                <li
                  key={item.id}
                  className="primo-list-item primo-row"
                  style={{ alignItems: 'flex-start', gap: 10 }}
                  data-testid={postId ? 'inbox-item-post' : 'inbox-item'}
                  data-unread={unread ? 'true' : 'false'}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 8,
                      height: 8,
                      marginTop: 6,
                      borderRadius: '50%',
                      flexShrink: 0,
                      background: unread ? 'var(--p-accent-solid, var(--p-accent))' : 'transparent',
                    }}
                  />
                  <div className="primo-stack" style={{ gap: 2, flex: 1 }}>
                    <span style={{ fontWeight: unread ? 700 : 500, fontSize: 14 }}>
                      {resolveNotificationText(item)}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--p-muted)' }}>
                      {formatBrusselsDateTime(item.created_at, locale)}
                    </span>
                  </div>
                  {postId && onOpenPost && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }}
                      data-testid="inbox-open-post"
                      onClick={() => onOpenPost(postId)}
                    >
                      <FormattedMessage id="hub.inboxOpenPost" />
                    </button>
                  )}
                  {convId && onOpenChat && (
                    <button
                      type="button"
                      className="primo-btn primo-btn-secondary"
                      style={{ minHeight: 36, padding: '4px 12px', fontSize: 13 }}
                      data-testid="inbox-open-chat"
                      onClick={() => onOpenChat(convId)}
                    >
                      <FormattedMessage id="chat.openThread" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            onClick={onMarkAllRead}
            data-testid="inbox-mark-all-read"
          >
            <FormattedMessage id="hub.markAllRead" />
          </button>
        </>
      )}

      {following && onMuteVenue && (hasPostItems || venueMuted) && (
        venueMuted ? (
          <p className="primo-banner primo-banner--ok" style={{ margin: 0, fontSize: 13.5 }} data-testid="inbox-venue-muted">
            <FormattedMessage id="hub.inboxMuted" values={{ venue: venueName }} />
          </p>
        ) : (
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="inbox-mute-venue"
            onClick={onMuteVenue}
          >
            <FormattedMessage id="hub.inboxMuteVenue" />
          </button>
        )
      )}

      {!following && (
        <button
          type="button"
          className="primo-btn primo-btn-primary"
          onClick={onToggleFollow}
        >
          <FormattedMessage id="hub.follow" />
        </button>
      )}
    </div>
  );
}
