import { FormattedMessage, useIntl } from 'react-intl';

export interface HeroIllustrationProps {
  venueLabel: string;
  message: string;
  accent?: string;
}

/**
 * Hero foreground SVG + stamgast notification card (design/landing/reference.html, §11.2).
 * Pure SVG/CSS, <= 5 KB, starts after intro fade, static lit frame under prefers-reduced-motion.
 */
export function HeroIllustration({
  venueLabel,
  message,
  accent = '#C2551F',
}: HeroIllustrationProps) {
  const intl = useIntl();

  return (
    <div className="primo-lp-hero-visual">
      <svg
        viewBox="0 0 560 420"
        className="primo-lp-hero-svg"
        role="img"
        aria-label={intl.formatMessage({ id: 'landing.heroAnimationLabel' })}
      >
        <rect x="0" y="330" width="560" height="90" fill="#E8DFCF" />
        <rect x="0" y="322" width="560" height="10" fill="#1B1A17" />
        <g>
          <rect x="20" y="170" width="120" height="152" fill="#D9CDB8" />
          <rect x="36" y="200" width="88" height="60" fill="#3A3833" />
          <rect x="62" y="272" width="36" height="50" fill="#1B1A17" />

          <rect x="150" y="120" width="130" height="202" fill="#1B1A17" />
          <rect x="166" y="150" width="98" height="40" fill="#3A3833" />
          <rect className="primo-lp-win" x="166" y="210" width="98" height="64" fill="#F4C46B" />
          <rect x="150" y="196" width="130" height="10" fill={accent} />

          <rect x="290" y="190" width="110" height="132" fill="#D9CDB8" />
          <rect x="304" y="214" width="82" height="52" fill="#3A3833" />
          <rect x="332" y="276" width="28" height="46" fill="#1B1A17" />

          <rect x="410" y="150" width="130" height="172" fill="#C9BBA3" />
          <rect x="426" y="176" width="98" height="56" fill="#3A3833" />
          <rect x="456" y="248" width="38" height="74" fill="#1B1A17" />
        </g>
        <g className="primo-lp-pin">
          <path
            d="M215 40c-22 0-40 17-40 39 0 30 40 66 40 66s40-36 40-66c0-22-18-39-40-39z"
            fill={accent}
          />
          <circle cx="215" cy="79" r="14" fill="#F6F1E7" />
        </g>
      </svg>

      <div className="primo-lp-hero-msg" data-testid="landing-hero-card">
        <span className="primo-lp-hero-msg-meta">
          {venueLabel} · <FormattedMessage id="landing.heroMsgTime" />
        </span>
        <span className="primo-lp-hero-msg-body">{message}</span>
      </div>
    </div>
  );
}

/**
 * Illustrated SVG miniature town panorama behind the hero (§11.2, design/landing/reference.html).
 * Compact repeating procedural town (< 6 KB SVG), pans slowly at md+, pauses when tab hidden
 * or under prefers-reduced-motion.
 */
const TOWN_HOUSES: ReadonlyArray<{ x: number; y: number; w: number; h: number; fill: string; roof: string }> = [
  { x: 0, y: 241, w: 66, h: 99, fill: '#F4A261', roof: '#7A2E1F' },
  { x: 72, y: 248, w: 80, h: 92, fill: '#E9C46A', roof: '#7A2E1F' },
  { x: 156, y: 256, w: 59, h: 84, fill: '#F2CC8F', roof: '#8C3B2A' },
  { x: 215, y: 249, w: 61, h: 91, fill: '#B5838D', roof: '#7A2E1F' },
  { x: 282, y: 245, w: 82, h: 95, fill: '#3D85C6', roof: '#7A2E1F' },
  { x: 368, y: 210, w: 83, h: 130, fill: '#E07A5F', roof: '#7A2E1F' },
  { x: 455, y: 223, w: 54, h: 117, fill: '#F4A261', roof: '#7A2E1F' },
  { x: 513, y: 237, w: 65, h: 103, fill: '#F2CC8F', roof: '#3A3833' },
  { x: 580, y: 190, w: 52, h: 150, fill: '#F2CC8F', roof: '#7A2E1F' },
  { x: 636, y: 197, w: 59, h: 143, fill: '#EAE2B7', roof: '#8C3B2A' },
  { x: 701, y: 201, w: 66, h: 139, fill: '#6D9DC5', roof: '#5C4033' },
  { x: 769, y: 237, w: 61, h: 103, fill: '#3D85C6', roof: '#5C4033' },
  { x: 834, y: 217, w: 77, h: 123, fill: '#9C6644', roof: '#7A2E1F' },
  { x: 911, y: 207, w: 78, h: 133, fill: '#81B29A', roof: '#3A3833' },
  { x: 1066, y: 197, w: 68, h: 143, fill: '#6D9DC5', roof: '#7A2E1F' },
  { x: 1140, y: 226, w: 51, h: 114, fill: '#9C6644', roof: '#7A2E1F' },
  { x: 1196, y: 203, w: 65, h: 137, fill: '#D4A373', roof: '#5C4033' },
  { x: 1261, y: 215, w: 75, h: 125, fill: '#81B29A', roof: '#8C3B2A' },
  { x: 1336, y: 224, w: 59, h: 116, fill: '#81B29A', roof: '#8C3B2A' },
  { x: 1398, y: 250, w: 77, h: 90, fill: '#81B29A', roof: '#8C3B2A' },
  { x: 1479, y: 243, w: 63, h: 97, fill: '#F4A261', roof: '#5C4033' },
  { x: 1547, y: 215, w: 72, h: 125, fill: '#EAE2B7', roof: '#3A3833' },
  { x: 1620, y: 238, w: 51, h: 102, fill: '#81B29A', roof: '#3A3833' },
  { x: 1671, y: 237, w: 77, h: 103, fill: '#D4A373', roof: '#7A2E1F' },
  { x: 1749, y: 192, w: 72, h: 148, fill: '#E9C46A', roof: '#5C4033' },
  { x: 1822, y: 254, w: 78, h: 86, fill: '#9C6644', roof: '#8C3B2A' },
  { x: 1903, y: 210, w: 71, h: 130, fill: '#F2CC8F', roof: '#8C3B2A' },
];

const TOWN_CARS: ReadonlyArray<{ x: number; y: number; fill: string; cls: string }> = [
  { x: 80, y: 422, fill: '#457B9D', cls: 'primo-lp-car' },
  { x: 310, y: 388, fill: '#2A9D8F', cls: 'primo-lp-car2' },
  { x: 540, y: 422, fill: '#E63946', cls: 'primo-lp-car' },
  { x: 770, y: 388, fill: '#E63946', cls: 'primo-lp-car2' },
  { x: 1000, y: 422, fill: '#E63946', cls: 'primo-lp-car' },
  { x: 1230, y: 388, fill: '#2A9D8F', cls: 'primo-lp-car2' },
  { x: 1460, y: 422, fill: '#F1FAEE', cls: 'primo-lp-car' },
  { x: 1690, y: 388, fill: '#2A9D8F', cls: 'primo-lp-car2' },
];

export function TiltShiftTownBackdrop({ paused }: { paused: boolean }) {
  return (
    <>
      <div
        className={`primo-lp-pan${paused ? ' primo-lp-pan--paused' : ''}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 2000 600" preserveAspectRatio="xMidYMid slice" className="primo-lp-town-svg">
          <rect x="0" y="0" width="2000" height="600" fill="#CFE3EA" />
          <rect x="0" y="330" width="2000" height="270" fill="#9DBF8A" />
          {TOWN_HOUSES.map((h) => (
            <g key={h.x}>
              <rect x={h.x} y={h.y} width={h.w} height={h.h} fill={h.fill} />
              <path d={`M${h.x} ${h.y}L${h.x + Math.round(h.w / 2)} ${h.y - 32}L${h.x + h.w} ${h.y}Z`} fill={h.roof} />
              <rect x={h.x + 10} y={h.y + 14} width={h.w - 20} height="10" fill="#FFF6DC" opacity="0.85" />
              <rect x={h.x + 10} y={h.y + 42} width={h.w - 20} height="10" fill="#FFF6DC" opacity="0.85" />
            </g>
          ))}
          {/* Town spire */}
          <rect x="980" y="120" width="56" height="220" fill="#B9A58A" />
          <path d="M980 120L1008 40L1036 120Z" fill="#5C6E7A" />
          {/* Street + dashed centre line */}
          <rect x="0" y="380" width="2000" height="70" fill="#5E5A55" />
          <line
            x1="0"
            y1="415"
            x2="2000"
            y2="415"
            stroke="#F6F1E7"
            strokeWidth="4"
            strokeDasharray="30 30"
          />
          {TOWN_CARS.map((c) => (
            <g key={`${c.x}-${c.y}`} className={c.cls}>
              <rect x={c.x} y={c.y} width="34" height="18" rx="6" fill={c.fill} />
              <rect x={c.x + 8} y={c.y + 3} width="16" height="12" rx="3" fill="#CFE3EA" opacity="0.8" />
            </g>
          ))}
          <rect x="0" y="450" width="2000" height="150" fill="#D9CDB8" />
          {Array.from({ length: 16 }, (_, idx) => {
            const cx = 40 + idx * 124;
            return (
              <g key={cx}>
                <rect x={cx - 3} y={488} width="6" height="24" fill="#6B4F3A" />
                <circle cx={cx} cy={488} r={19 + (idx % 3) * 2} fill="#5E8C61" />
              </g>
            );
          })}
        </svg>
      </div>
      <div className="primo-lp-tilt primo-lp-tilt--top" aria-hidden="true" />
      <div className="primo-lp-tilt primo-lp-tilt--bot" aria-hidden="true" />
      <div className="primo-lp-wash" aria-hidden="true" />
    </>
  );
}
