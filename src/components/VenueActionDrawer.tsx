import { useState, type ReactNode } from 'react';
import { FormattedMessage } from 'react-intl';

export interface DrawerMenuItem {
  id: string;
  labelId: string;
}

interface VenueActionMenuProps {
  items: DrawerMenuItem[];
  onSelect: (id: string) => void;
  /** Optional pinned row rendered at the very top of the Primo-knop menu (e.g. "Jouw Primo-code", §16.7.22). */
  pinnedHeader?: (closeMenu: () => void) => ReactNode;
}

/**
 * Compact action menu exposing the TESTIDS.md contract (`primo-button`, `menu-item-${id}`)
 * without pulling in Phase 08e's full 4-group customizer.
 */
export function VenueActionMenu({ items, onSelect, pinnedHeader }: VenueActionMenuProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="primo-action-menu">
      <button
        type="button"
        className="primo-brand-btn"
        data-testid="primo-button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        PRIMO<span className="primo-brand-dot">.</span>
      </button>
      {open && (
        <div className="primo-action-dropdown" role="menu">
          {pinnedHeader && pinnedHeader(() => setOpen(false))}
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="primo-btn primo-btn-secondary"
              data-testid={`menu-item-${item.id}`}
              onClick={() => {
                setOpen(false);
                onSelect(item.id);
              }}
            >
              <FormattedMessage id={item.labelId} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface VenueActionDrawerProps {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Calm, opaque slide-in detail window (docs/DESIGN_STANDARD.md §1, TESTIDS.md `detail` / `detail-close`).
 */
export function VenueActionDrawer({
  open,
  title,
  onClose,
  children,
}: VenueActionDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="primo-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="primo-drawer" data-testid="detail">
        <div className="primo-drawer-head">
          <h2 className="primo-heading" style={{ fontSize: 20 }}>
            {title}
          </h2>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            data-testid="detail-close"
            onClick={onClose}
          >
            <FormattedMessage id="common.close" />
          </button>
        </div>
        <div className="primo-drawer-body">{children}</div>
      </div>
    </div>
  );
}
