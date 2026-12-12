import type { KeyboardEvent, MouseEvent } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { clampFocal } from '@/components/ResponsiveImage';

export interface FocalPointPickerProps {
  imageUrl: string;
  focalX: number;
  focalY: number;
  onChange: (nextX: number, nextY: number) => void;
  labelId?: string;
  aspectRatio?: string;
  testId?: string;
}

/**
 * Tap/click + keyboard-accessible focal point picker (PRIMO_SPEC.md §11.3).
 * Tapping anywhere on the preview updates (focalX, focalY) in [0, 1].
 */
export function FocalPointPicker({
  imageUrl,
  focalX,
  focalY,
  onChange,
  labelId = 'focal.hint',
  aspectRatio = '16 / 9',
  testId = 'focal-picker',
}: FocalPointPickerProps) {
  const intl = useIntl();
  const safeX = clampFocal(focalX);
  const safeY = clampFocal(focalY);
  const pctX = Math.round(safeX * 100);
  const pctY = Math.round(safeY * 100);

  const handleClick = (ev: MouseEvent<HTMLDivElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height));
    onChange(Number(x.toFixed(3)), Number(y.toFixed(3)));
  };

  const handleKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    const step = 0.05;
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      onChange(Number(Math.max(0, safeX - step).toFixed(3)), safeY);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      onChange(Number(Math.min(1, safeX + step).toFixed(3)), safeY);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      onChange(safeX, Number(Math.max(0, safeY - step).toFixed(3)));
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      onChange(safeX, Number(Math.min(1, safeY + step).toFixed(3)));
    }
  };

  return (
    <div className="primo-stack" style={{ gap: 6 }}>
      <div className="primo-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 12 }}>
          <FormattedMessage id={labelId} />
        </span>
        <div className="primo-row" style={{ gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600 }} data-testid={`${testId}-coords`}>
            <FormattedMessage id="focal.positionLabel" values={{ x: pctX, y: pctY }} />
          </span>
          <button
            type="button"
            className="primo-btn primo-btn-secondary"
            style={{ minHeight: 44, padding: '4px 12px', fontSize: 12 }}
            onClick={() => onChange(0.5, 0.5)}
          >
            <FormattedMessage id="focal.resetCenter" />
          </button>
        </div>
      </div>

      <div
        className="primo-focal-picker"
        data-testid={testId}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role="button"
        tabIndex={0}
        aria-label={intl.formatMessage({ id: labelId })}
        style={{ aspectRatio, maxHeight: 200 }}
      >
        <img
          src={imageUrl}
          alt=""
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: `${pctX}% ${pctY}%`,
            display: 'block',
          }}
        />
        <span
          className="primo-focal-dot"
          style={{
            left: `${pctX}%`,
            top: `${pctY}%`,
          }}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
