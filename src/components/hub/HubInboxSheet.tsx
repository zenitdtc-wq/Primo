import { FormattedMessage } from 'react-intl';
import { formatBrusselsDateTime } from '@/lib/datetime';
import type { SupportedLocale } from '@/i18n/messages';

export interface HubNotificationRow {
  id: string;
  template: string;
  payload: Record<string, unknown> | null;
  created_at: string;
}

export interface HubInboxSheetProps {
  isLoggedIn: boolean;
  following: boolean;
  locale: SupportedLocale;
  notifications: HubNotificationRow[];
  lastSeenAt: number;
  onMarkAllRead: () => void;
  onToggleFollow: () => void;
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

/**
 * Calm notification inbox opened from the header bell ([data-testid="inbox-bell"]).
 */
export function HubInboxSheet({
  isLoggedIn,
  following,
  locale,
  notifications,
  lastSeenAt,
  onMarkAllRead,
  onToggleFollow,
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
              const unread = Date.parse(item.created_at) > lastSeenAt;
              return (
                <li
                  key={item.id}
                  className="primo-list-item primo-row"
                  style={{ alignItems: 'flex-start', gap: 10 }}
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
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            onClick={onMarkAllRead}
          >
            <FormattedMessage id="hub.markAllRead" />
          </button>
        </>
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
