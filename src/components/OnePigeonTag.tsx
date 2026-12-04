import { FormattedMessage, useIntl } from 'react-intl';

export function OnePigeonTag({ floatingLogin = false }: { floatingLogin?: boolean }) {
  const intl = useIntl();
  const label = `${intl.formatMessage({ id: 'brand.productOf' })} ${intl.formatMessage({ id: 'brand.onePigeon' })}`;

  return (
    <a
      href="https://onepigeon.app"
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      className={floatingLogin ? 'onepigeon-pill onepigeon-pill--login' : 'onepigeon-pill'}
    >
      <img
        src="/media/onepigeon-bird-white.png"
        alt=""
        width={24}
        height={23}
        style={{ display: 'block', width: 24, height: 23 }}
      />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <span className="onepigeon-pill-kicker">
          <FormattedMessage id="brand.productOf" />
        </span>
        <span className="onepigeon-pill-name">
          <FormattedMessage id="brand.onePigeon" />
        </span>
      </span>
    </a>
  );
}
