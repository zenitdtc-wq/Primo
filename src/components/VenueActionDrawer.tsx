import { useState, type ReactNode } from 'react';
import { FormattedMessage } from 'react-intl';

export interface DrawerMenuItem {
  id: string;
  labelId: string;
  hintId?: string;
}

export interface DrawerMenuGroup {
  id: string;
  labelId: string;
  items: DrawerMenuItem[];
}

interface VenueActionMenuProps {
  items: DrawerMenuItem[];
  /** Optional demo-style grouped sections; if provided, renders grouped menu instead of flat list */
  groups?: DrawerMenuGroup[];
  onSelect: (id: string) => void;
  /** Optional pinned row rendered at the very top of the Primo-knop menu (e.g. "Jouw Primo-code", §16.7.22). */
  pinnedHeader?: (closeMenu: () => void) => ReactNode;
}

/**
 * Action menu exposing the TESTIDS.md contract (`primo-button`, `menu-item-${id}`).
 * Supports both flat items and demo-style grouped sections (all open by default so
 * every `menu-item-${id}` is directly reachable after opening `primo-button`).
 */
export function VenueActionMenu({
  items,
  groups,
  onSelect,
  pinnedHeader,
}: VenueActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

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
        <div
          className={`primo-action-dropdown${groups && groups.length > 0 ? ' primo-action-dropdown--grouped' : ''}`}
          role="menu"
        >
          {pinnedHeader && pinnedHeader(() => setOpen(false))}
          {groups && groups.length > 0
            ? groups.map((group) => {
                const expanded = !collapsedGroups[group.id];
                return (
                  <div key={group.id}>
                    <button
                      type="button"
                      className="primo-menu-sec"
                      aria-expanded={expanded}
                      onClick={() => toggleGroup(group.id)}
                    >
                      <span>
                        <FormattedMessage id={group.labelId} />
                      </span>
                      <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
                    </button>
                    {expanded &&
                      group.items.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          className="primo-menu-row"
                          data-testid={`menu-item-${item.id}`}
                          onClick={() => {
                            setOpen(false);
                            onSelect(item.id);
                          }}
                        >
                          <span>
                            <span className="primo-menu-row-title">
                              <FormattedMessage id={item.labelId} />
                            </span>
                            {item.hintId && (
                              <span className="primo-menu-row-hint">
                                <FormattedMessage id={item.hintId} />
                              </span>
                            )}
                          </span>
                          <span aria-hidden="true" style={{ color: 'var(--p-muted)' }}>
                            ›
                          </span>
                        </button>
                      ))}
                  </div>
                );
              })
            : items.map((item) => (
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
