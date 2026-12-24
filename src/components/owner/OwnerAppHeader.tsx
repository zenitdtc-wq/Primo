import { FormattedMessage, useIntl } from 'react-intl';
import { VenueActionMenu, type DrawerMenuGroup } from '@/components/VenueActionDrawer';
import { VenueEmblem } from '@/components/chrome/VenueEmblem';
import { usePrimoTheme } from '@/theme/PrimoThemeProvider';
import { getVenueInitials } from '@/lib/ownerAppFlag';
import {
  ALL_LOOKS,
  DEMO_LOOKS,
  isLookAllowedForVenue,
  type VenueLookPolicyContext,
} from '@/lib/looks';
import { buildVenueQrUrl, formatPrimoShortCode, qrSvg } from '@/qr/generate';
import { formatBrusselsDate } from '@/lib/datetime';
import { useLocale } from '@/i18n/LocaleProvider';

export interface OwnerAppHeaderProps {
  venueName: string;
  logoUrl?: string | null;
  subtitle: string;
  lookSlug: string;
  primoCode?: string | null;
  createdAt?: string | null;
  policy: VenueLookPolicyContext;
  unreadCount: number;
  menuGroups: DrawerMenuGroup[];
  onOpenInbox: () => void;
  onSelectMenuAction: (id: string) => void;
  onQuickLookSelect: (lookSlug: string) => void;
  onOpenPrimoCode: () => void;
}

/**
 * Sticky venue header matching public/demo/index.html `.hdr` (owner view):
 * badge (`.bdg`), venue name + dynamic subtitle (`.vn`), inbox bell (`.ib`),
 * and `PRIMO•` accordion menu with quick Look chips + pinned Primo-code.
 */
export function OwnerAppHeader({
  venueName,
  logoUrl,
  subtitle,
  lookSlug,
  primoCode,
  createdAt,
  policy,
  unreadCount,
  menuGroups,
  onOpenInbox,
  onSelectMenuAction,
  onQuickLookSelect,
  onOpenPrimoCode,
}: OwnerAppHeaderProps) {
  const intl = useIntl();
  const { locale } = useLocale();
  const { isPro } = usePrimoTheme();
  const initials = getVenueInitials(venueName);

  const allowedLooks = (policy.tone === 'sober' || policy.isStarter ? ALL_LOOKS : DEMO_LOOKS).filter(
    (l) => isLookAllowedForVenue(l.slug, policy),
  );

  return (
    <header className="primo-hub-header primo-owner-header" data-testid="owner-app-header">
      <div className="primo-hub-header-left">
        {isPro ? (
          <VenueEmblem name={venueName} logoUrl={logoUrl} />
        ) : (
          <span className="primo-hub-header-badge primo-owner-header-badge" aria-hidden="true">
            {initials}
          </span>
        )}
        <div className="primo-hub-header-vn">
          <span className="primo-hub-header-name">{venueName}</span>
          <span className="primo-hub-header-status" data-testid="header-status">
            {subtitle}
          </span>
        </div>
      </div>

      <div className="primo-hub-header-actions">
        <button
          type="button"
          className="primo-hub-bell"
          data-testid="inbox-bell"
          aria-label={intl.formatMessage(
            { id: 'hub.notificationsBellAria' },
            { count: unreadCount },
          )}
          onClick={onOpenInbox}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
            <path d="M10 20a2 2 0 0 0 4 0" />
          </svg>
          {unreadCount > 0 && (
            <em className="primo-hub-bell-badge">{unreadCount > 9 ? '9+' : unreadCount}</em>
          )}
        </button>

        <VenueActionMenu
          items={menuGroups.flatMap((g) => g.items)}
          groups={menuGroups}
          accordion
          groupTestIdPrefix="owner-menu-group-"
          onSelect={onSelectMenuAction}
          pinnedHeader={(closeMenu) => (
            <div className="primo-owner-menu-pinned">
              {allowedLooks.length > 1 && (
                <div className="primo-owner-mlook">
                  <span className="primo-owner-mlook-lbl">
                    <FormattedMessage id="ownerApp.lookQuickTitle" />
                  </span>
                  <div className="primo-owner-mlk" data-testid="owner-look-chips">
                    {allowedLooks.map((l) => (
                      <button
                        key={l.slug}
                        type="button"
                        className="primo-owner-mlc"
                        data-testid={`look-chip-${l.slug}`}
                        aria-pressed={lookSlug === l.slug}
                        onClick={() => {
                          closeMenu();
                          onQuickLookSelect(l.slug);
                        }}
                      >
                        <i
                          aria-hidden="true"
                          style={{
                            background: l.slug === 'cartoon' ? '#FFB627' : l.tokens.bg,
                          }}
                        />
                        {l.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {primoCode && (
                <button
                  type="button"
                  role="menuitem"
                  className="primo-owner-pcode"
                  data-testid="primo-code-pinned"
                  onClick={() => {
                    closeMenu();
                    onOpenPrimoCode();
                  }}
                >
                  <span
                    className="primo-owner-pcode-qr"
                    aria-hidden="true"
                    dangerouslySetInnerHTML={{
                      __html: qrSvg(buildVenueQrUrl(primoCode, 'toog'), 170),
                    }}
                  />
                  <span className="primo-owner-pcode-body">
                    <span className="primo-owner-pcode-t">
                      <FormattedMessage id="primoCode.pinned" />
                    </span>
                    <span className="primo-owner-pcode-c">
                      {formatPrimoShortCode(primoCode)}
                    </span>
                    {createdAt && (
                      <span className="primo-owner-pcode-h">
                        <FormattedMessage
                          id="primoCode.pinnedHint"
                          values={{ date: formatBrusselsDate(createdAt, locale) }}
                        />
                      </span>
                    )}
                  </span>
                  <span aria-hidden="true" className="primo-owner-pcode-chev">
                    ›
                  </span>
                </button>
              )}
            </div>
          )}
        />
      </div>
    </header>
  );
}
