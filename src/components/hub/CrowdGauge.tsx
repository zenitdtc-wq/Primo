import { useId } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import type { CrowdLevel } from '@/logic/surfaces';

const ZONES = ['#3FAE49', '#FFC61A', '#FF8A1A', '#E0302A'] as const;
const CX = 60;
const CY = 58;
const R_OUT = 48;
const R_IN = 30;

function polarPt(angleDeg: number, radius: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [CX + radius * Math.cos(rad), CY - radius * Math.sin(rad)];
}

function buildArcPath(a1: number, a2: number): string {
  const [x1, y1] = polarPt(a1, R_OUT);
  const [x2, y2] = polarPt(a2, R_OUT);
  const [x3, y3] = polarPt(a2, R_IN);
  const [x4, y4] = polarPt(a1, R_IN);
  return `M${x1} ${y1} A${R_OUT} ${R_OUT} 0 0 1 ${x2} ${y2} L${x3} ${y3} A${R_IN} ${R_IN} 0 0 0 ${x4} ${y4}Z`;
}

export function crowdI18nKeyFor(level: CrowdLevel): string {
  switch (level) {
    case 0:
      return 'hub.crowdQuiet';
    case 1:
      return 'hub.crowdCozy';
    case 2:
      return 'hub.crowdBusy';
    default:
      return 'hub.crowdFull';
  }
}

export interface CrowdGaugeProps {
  level: CrowdLevel;
  bubble?: string;
}

/**
 * Semi-circular 4-zone crowd gauge with animated needle (public/demo/index.html `gauge()`).
 * Always pairs color zones with text label (WCAG non-color-only meaning).
 */
export function CrowdGauge({ level, bubble }: CrowdGaugeProps) {
  const intl = useIntl();
  const gradId = useId();
  const clamped = Math.max(0, Math.min(3, level)) as CrowdLevel;
  const labelText = intl.formatMessage({ id: crowdI18nKeyFor(clamped) });
  const needleDeg = -67.5 + 45 * clamped;

  return (
    <div className="primo-crowd-wrap" data-testid="hub-crowd-gauge">
      {bubble?.trim() && <div className="primo-crowd-bubble">{bubble.trim()}</div>}
      <svg
        className="primo-crowd-svg"
        viewBox="0 0 120 70"
        role="img"
        aria-label={labelText}
      >
        <path
          data-gauge-shadow="true"
          d={buildArcPath(180, 0)}
          transform="translate(2.5,2.5)"
          fill="#10142a"
        />
        {ZONES.map((fill, idx) => (
          <path
            key={fill}
            data-gauge-stroke="true"
            d={buildArcPath(180 - 45 * idx, 135 - 45 * idx)}
            fill={fill}
            stroke="#10142a"
            strokeWidth="2"
          />
        ))}
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.58" />
            <stop offset="0.55" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={buildArcPath(180, 0)} fill={`url(#${gradId})`} pointerEvents="none" />
        <g
          className="primo-crowd-needle"
          style={{ transform: `rotate(${needleDeg}deg)` }}
          pointerEvents="none"
        >
          <path
            data-gauge-fill="true"
            d={`M${CX - 4} ${CY} L${CX} ${CY - 44} L${CX + 4} ${CY}Z`}
            fill="#10142a"
          />
        </g>
        <circle
          data-gauge-fill="true"
          data-gauge-stroke="true"
          cx={CX}
          cy={CY}
          r="7"
          fill="#10203f"
          stroke="#10142a"
          strokeWidth="2"
        />
        <circle cx={CX - 2} cy={CY - 2} r="2" fill="#ffffff" />
      </svg>
      <div className="primo-crowd-label">{labelText}</div>
      <span className="primo-crowd-sub">
        <FormattedMessage id="hub.reportedByVenue" />
      </span>
    </div>
  );
}
