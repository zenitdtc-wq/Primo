import { FormattedMessage } from 'react-intl';

export interface PrimoSwitchProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  disabled?: boolean;
  testId?: string;
  venueSlug?: string;
}

/**
 * Accessible sliding toggle switch (role="switch", aria-checked only — no invalid aria-pressed).
 * Displays both a tactile sliding thumb track and an explicit "aan"/"uit" ("on"/"off") state label
 * so state is never communicated by colour alone.
 */
export function PrimoSwitch({
  checked,
  onToggle,
  ariaLabel,
  disabled = false,
  testId,
  venueSlug,
}: PrimoSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`primo-switch${checked ? ' is-on' : ''}`}
      data-testid={testId}
      data-venue-slug={venueSlug}
      onClick={onToggle}
    >
      <span className="primo-switch-track" aria-hidden="true">
        <span className="primo-switch-thumb" />
      </span>
      <span className="primo-switch-label">
        <FormattedMessage id={checked ? 'me.pushStateOn' : 'me.pushStateOff'} />
      </span>
    </button>
  );
}
