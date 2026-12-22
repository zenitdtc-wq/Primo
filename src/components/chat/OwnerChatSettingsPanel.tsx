import { useEffect, useState, type FormEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import {
  CHAT_MAX_QUICK_REPLIES,
  mapChatErrorToI18nKey,
  mergeChatSettings,
  saveChatSettings,
  type ChatMode,
  type VenueChatSettings,
} from '@/lib/chat';
import { PrimoSwitch } from '@/components/PrimoSwitch';

export interface OwnerChatSettingsPanelProps {
  venueId: string;
  initialSettings: VenueChatSettings;
  isOwner: boolean;
  canEditQuickReplies: boolean;
  onSaved?: (next: VenueChatSettings) => void;
}

const MODES: ReadonlyArray<{ id: ChatMode; labelId: string }> = [
  { id: 'off', labelId: 'chat.modeOff' },
  { id: 'bookings_only', labelId: 'chat.modeBookingsOnly' },
  { id: 'open', labelId: 'chat.modeOpen' },
];

export function OwnerChatSettingsPanel({
  venueId,
  initialSettings,
  isOwner,
  canEditQuickReplies,
  onSaved,
}: OwnerChatSettingsPanelProps) {
  const intl = useIntl();
  const [settings, setSettings] = useState<VenueChatSettings>(() => mergeChatSettings(initialSettings));
  const [newQuickReply, setNewQuickReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSettings(mergeChatSettings(initialSettings));
  }, [initialSettings]);

  const persist = async (patch: Parameters<typeof saveChatSettings>[1], successId = 'chat.settingsSaved') => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    const { data, error: err } = await saveChatSettings(venueId, patch);
    setBusy(false);
    if (err) {
      setError(intl.formatMessage({ id: mapChatErrorToI18nKey(err) }));
      return;
    }
    const merged = mergeChatSettings(data ?? { ...settings, ...patch });
    setSettings(merged);
    onSaved?.(merged);
    setFeedback(intl.formatMessage({ id: successId }));
  };

  const handleSelectMode = async (mode: ChatMode) => {
    if (!isOwner || busy) return;
    await persist({ mode });
  };

  const handleSaveHours = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!isOwner || busy) return;
    await persist({
      hours_enabled: settings.hours_enabled,
      hours_from: settings.hours_from,
      hours_until: settings.hours_until,
      auto_reply_text: settings.auto_reply_text,
    });
  };

  const handleAddQuickReply = async (ev: FormEvent) => {
    ev.preventDefault();
    const cleaned = newQuickReply.trim().slice(0, 200);
    if (!cleaned || !canEditQuickReplies || busy) return;
    if (settings.quick_replies.length >= CHAT_MAX_QUICK_REPLIES) return;
    const next = [...settings.quick_replies, cleaned];
    setNewQuickReply('');
    await persist({ quick_replies: next }, 'chat.quickReplySaved');
  };

  const handleRemoveQuickReply = async (index: number) => {
    if (!canEditQuickReplies || busy) return;
    const next = settings.quick_replies.filter((_, i) => i !== index);
    await persist({ quick_replies: next }, 'chat.quickReplySaved');
  };

  return (
    <section
      className="primo-card primo-card--calm primo-stack"
      data-testid="owner-chat-settings-panel"
    >
      <h2 className="primo-heading" style={{ margin: 0, fontSize: 18 }}>
        <FormattedMessage id="chat.settingsTitle" />
      </h2>

      {feedback && (
        <div className="primo-banner primo-banner--ok" role="status" data-testid="chat-settings-feedback">
          {feedback}
        </div>
      )}
      {error && (
        <div className="primo-banner primo-banner--err" role="alert">
          {error}
        </div>
      )}

      {/* Chat mode (owner-only; exact data-testid="chat-mode-${mode}" for W23) */}
      <div className="primo-stack" style={{ gap: 8 }}>
        <span style={{ fontWeight: 700, fontSize: 14 }}>
          <FormattedMessage id="chat.modeLabel" />
        </span>
        <div className="primo-chat-mode-grid" role="group" aria-label={intl.formatMessage({ id: 'chat.modeLabel' })}>
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`primo-chat-chip${settings.mode === m.id ? ' is-active' : ''}`}
              aria-pressed={settings.mode === m.id}
              data-testid={`chat-mode-${m.id}`}
              disabled={!isOwner || busy}
              onClick={() => void handleSelectMode(m.id)}
            >
              <FormattedMessage id={m.labelId} />
            </button>
          ))}
        </div>
        {!isOwner && (
          <span className="primo-notify-hint">
            <FormattedMessage id="chat.ownerOnlyModeHint" />
          </span>
        )}
      </div>

      {/* Chat hours + auto-reply (owner-only) */}
      <form className="primo-stack" style={{ gap: 10 }} onSubmit={(ev) => void handleSaveHours(ev)}>
        <div className="primo-notify-row">
          <div className="primo-stack" style={{ gap: 2 }}>
            <strong style={{ fontSize: 14 }}>
              <FormattedMessage id="chat.hoursLabel" />
            </strong>
            <span className="primo-notify-hint">
              <FormattedMessage id="chat.hoursHint" />
            </span>
          </div>
          <PrimoSwitch
            checked={settings.hours_enabled}
            disabled={!isOwner || busy}
            testId="chat-hours-toggle"
            ariaLabel={intl.formatMessage({ id: 'chat.hoursLabel' })}
            onToggle={() =>
              setSettings((prev) => ({ ...prev, hours_enabled: !prev.hours_enabled }))
            }
          />
        </div>

        {settings.hours_enabled && (
          <>
            <div className="primo-row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <label className="primo-field" style={{ flex: '1 1 120px' }}>
                <FormattedMessage id="chat.hoursFrom" />
                <input
                  type="time"
                  className="primo-input"
                  data-testid="chat-hours-from"
                  disabled={!isOwner || busy}
                  value={settings.hours_from}
                  onChange={(ev) => setSettings((prev) => ({ ...prev, hours_from: ev.target.value }))}
                />
              </label>
              <label className="primo-field" style={{ flex: '1 1 120px' }}>
                <FormattedMessage id="chat.hoursUntil" />
                <input
                  type="time"
                  className="primo-input"
                  data-testid="chat-hours-until"
                  disabled={!isOwner || busy}
                  value={settings.hours_until}
                  onChange={(ev) => setSettings((prev) => ({ ...prev, hours_until: ev.target.value }))}
                />
              </label>
            </div>
            <label className="primo-field">
              <FormattedMessage id="chat.autoReplyLabel" />
              <textarea
                className="primo-chat-textarea"
                rows={2}
                maxLength={300}
                data-testid="chat-autoreply-input"
                disabled={!isOwner || busy}
                value={settings.auto_reply_text}
                onChange={(ev) =>
                  setSettings((prev) => ({ ...prev, auto_reply_text: ev.target.value }))
                }
                placeholder={intl.formatMessage({ id: 'chat.autoReplyPlaceholder' })}
              />
            </label>
          </>
        )}

        {isOwner && (
          <button
            type="submit"
            className="primo-btn primo-btn-primary"
            data-testid="chat-hours-save"
            disabled={busy}
          >
            <FormattedMessage id="chat.saveHoursBtn" />
          </button>
        )}
      </form>

      {/* Quick replies (owner + staff) */}
      <div className="primo-stack" style={{ gap: 8, paddingTop: 8, borderTop: '1.5px solid var(--primo-ink)' }}>
        <strong style={{ fontSize: 14 }}>
          <FormattedMessage id="chat.quickRepliesTitle" />
        </strong>
        {settings.quick_replies.length > 0 && (
          <ul className="primo-list">
            {settings.quick_replies.map((qr, idx) => (
              <li key={`${idx}-${qr}`} className="primo-list-item primo-notify-row">
                <span style={{ fontSize: 13.5 }}>{qr}</span>
                {canEditQuickReplies && (
                  <button
                    type="button"
                    className="primo-btn primo-btn-secondary"
                    style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
                    disabled={busy}
                    onClick={() => void handleRemoveQuickReply(idx)}
                  >
                    <FormattedMessage id="common.delete" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canEditQuickReplies && settings.quick_replies.length < CHAT_MAX_QUICK_REPLIES && (
          <form className="primo-row" style={{ gap: 8 }} onSubmit={(ev) => void handleAddQuickReply(ev)}>
            <input
              type="text"
              className="primo-input"
              maxLength={200}
              data-testid="chat-quick-reply-input"
              value={newQuickReply}
              onChange={(ev) => setNewQuickReply(ev.target.value)}
              placeholder={intl.formatMessage({ id: 'chat.quickReplyPlaceholder' })}
            />
            <button
              type="submit"
              className="primo-btn primo-btn-secondary"
              data-testid="chat-quick-reply-add"
              disabled={busy || newQuickReply.trim().length === 0}
            >
              <FormattedMessage id="chat.quickReplyAdd" />
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
