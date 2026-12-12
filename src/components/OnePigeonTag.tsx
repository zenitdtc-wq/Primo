import { forwardRef } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';

export interface OnePigeonTagProps {
  floatingLogin?: boolean;
  variant?: 'inline' | 'login' | 'floating';
  visible?: boolean;
  testId?: string;
}

export const OnePigeonTag = forwardRef<HTMLAnchorElement, OnePigeonTagProps>(function OnePigeonTag(
  { floatingLogin = false, variant, visible = true, testId },
  ref,
) {
  const intl = useIntl();
  const label = `${intl.formatMessage({ id: 'brand.productOf' })} ${intl.formatMessage({ id: 'brand.onePigeon' })}`;
  const resolvedVariant = variant ?? (floatingLogin ? 'login' : 'inline');

  const className =
    resolvedVariant === 'login'
      ? 'onepigeon-pill onepigeon-pill--login'
      : resolvedVariant === 'floating'
        ? `onepigeon-pill onepigeon-pill--floating${visible ? ' onepigeon-pill--visible' : ''}`
        : 'onepigeon-pill';

  return (
    <a
      ref={ref}
      href="https://onepigeon.app"
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      aria-hidden={resolvedVariant === 'floating' && !visible ? true : undefined}
      tabIndex={resolvedVariant === 'floating' && !visible ? -1 : undefined}
      data-testid={testId}
      className={className}
    >
      <img
        src="/media/onepigeon-bird-white.png"
        alt=""
        width={24}
        height={23}
        style={{ display: 'block', width: 24, height: 23, flexShrink: 0 }}
      />
      <span className="onepigeon-pill-text">
        <span className="onepigeon-pill-kicker">
          <FormattedMessage id="brand.productOf" />
        </span>
        <span className="onepigeon-pill-name">
          <FormattedMessage id="brand.onePigeon" />
        </span>
      </span>
    </a>
  );
});
