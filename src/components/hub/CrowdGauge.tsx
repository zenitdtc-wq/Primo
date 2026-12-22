import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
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

function computeZoneFromPointer(
  clientX: number,
  clientY: number,
  rect: DOMRect,
): CrowdLevel | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((clientX - rect.left) * 120) / rect.width - 60;
  const y = 58 - ((clientY - rect.top) * 70) / rect.height;
  let angle = (Math.atan2(y, x) * 180) / Math.PI;
  if (angle < 0) angle = x < 0 ? 180 : 0;
  const zone = Math.min(3, Math.max(0, Math.floor((180 - angle) / 45)));
  return zone as CrowdLevel;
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
  /** Optional array of speech bubbles to rotate through when no explicit single bubble override is set. */
  bubbles?: ReadonlyArray<string>;
  /** Rotation interval in milliseconds when multiple bubbles are available (default: 5000ms). */
  rotationMs?: number;
  /** Enables owner needle dragging, zone tapping, and keyboard slider controls (demo `setupGauge()`). */
  interactive?: boolean;
  onChange?: (level: CrowdLevel) => void;
  /** Optional override for the small caption below the level text (default: hub.reportedByVenue). */
  subLabelId?: string;
}

/**
 * Semi-circular 4-zone crowd gauge with animated needle (public/demo/index.html `gauge()`).
 * Always pairs color zones with text label (WCAG non-color-only meaning).
 */
export function CrowdGauge({
  level,
  bubble,
  bubbles,
  rotationMs = 5000,
  interactive = false,
  onChange,
  subLabelId,
}: CrowdGaugeProps) {
  const intl = useIntl();
  const gradId = useId();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);
  const draggedLevelRef = useRef<CrowdLevel | null>(null);

  const clamped = Math.max(0, Math.min(3, level)) as CrowdLevel;
  const labelText = intl.formatMessage({ id: crowdI18nKeyFor(clamped) });
  const needleDeg = -67.5 + 45 * clamped;

  const effectiveBubbles = useMemo(() => {
    const trimmedOverride = bubble?.trim();
    if (trimmedOverride) return [trimmedOverride];
    return (bubbles ?? []).map((b) => b.trim()).filter(Boolean);
  }, [bubble, bubbles]);

  const bubblesKey = effectiveBubbles.join('\u0000');
  const [bubbleIndex, setBubbleIndex] = useState(0);

  useEffect(() => {
    setBubbleIndex(0);
  }, [clamped, bubblesKey]);

  useEffect(() => {
    if (effectiveBubbles.length <= 1) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const timer = window.setInterval(() => {
      setBubbleIndex((prev) => (prev + 1) % effectiveBubbles.length);
    }, rotationMs);
    return () => window.clearInterval(timer);
  }, [effectiveBubbles.length, bubblesKey, rotationMs]);

  const activeBubble = effectiveBubbles[bubbleIndex % Math.max(1, effectiveBubbles.length)] ?? '';
  const canCycleBubble = effectiveBubbles.length > 1;

  const commitLevel = (next: CrowdLevel) => {
    if (!interactive || !onChange) return;
    if (next !== clamped) {
      onChange(next);
    }
  };

  const handlePointerDown = (ev: PointerEvent<SVGSVGElement>) => {
    if (!interactive || !svgRef.current) return;
    draggingRef.current = true;
    try {
      svgRef.current.setPointerCapture(ev.pointerId);
    } catch {
      // jsdom does not implement setPointerCapture
    }
    const zone = computeZoneFromPointer(
      ev.clientX,
      ev.clientY,
      svgRef.current.getBoundingClientRect(),
    );
    if (zone !== null) {
      draggedLevelRef.current = zone;
    }
  };

  const handlePointerMove = (ev: PointerEvent<SVGSVGElement>) => {
    if (!interactive || !draggingRef.current || !svgRef.current) return;
    const zone = computeZoneFromPointer(
      ev.clientX,
      ev.clientY,
      svgRef.current.getBoundingClientRect(),
    );
    if (zone !== null) {
      draggedLevelRef.current = zone;
    }
  };

  const handlePointerUp = () => {
    if (!interactive || !draggingRef.current) return;
    draggingRef.current = false;
    const next = draggedLevelRef.current;
    draggedLevelRef.current = null;
    if (next !== null) {
      commitLevel(next);
    }
  };

  const handleKeyDown = (ev: KeyboardEvent<SVGSVGElement>) => {
    if (!interactive) return;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      commitLevel(Math.min(3, clamped + 1) as CrowdLevel);
    } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      commitLevel(Math.max(0, clamped - 1) as CrowdLevel);
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      commitLevel(0);
    } else if (ev.key === 'End') {
      ev.preventDefault();
      commitLevel(3);
    }
  };

  const effectiveSubLabelId =
    subLabelId ?? (interactive ? 'ownerApp.crowdDragHint' : 'hub.reportedByVenue');

  return (
    <div className="primo-crowd-wrap" data-testid="hub-crowd-gauge">
      {activeBubble &&
        (canCycleBubble ? (
          <button
            type="button"
            className="primo-crowd-bubble primo-crowd-bubble--cycle"
            data-testid="crowd-bubble"
            aria-label={intl.formatMessage(
              { id: 'crowdTexts.tapToCycle' },
              { text: activeBubble },
            )}
            onClick={() => setBubbleIndex((prev) => (prev + 1) % effectiveBubbles.length)}
          >
            {activeBubble}
          </button>
        ) : (
          <div className="primo-crowd-bubble" data-testid="crowd-bubble">
            {activeBubble}
          </div>
        ))}
      <svg
        ref={svgRef}
        className={`primo-crowd-svg${interactive ? ' primo-crowd-svg--interactive' : ''}`}
        viewBox="0 0 120 70"
        role={interactive ? 'slider' : 'img'}
        tabIndex={interactive ? 0 : undefined}
        aria-label={
          interactive
            ? intl.formatMessage({ id: 'studio.crowdMeter' })
            : labelText
        }
        aria-valuemin={interactive ? 0 : undefined}
        aria-valuemax={interactive ? 3 : undefined}
        aria-valuenow={interactive ? clamped : undefined}
        aria-valuetext={interactive ? labelText : undefined}
        data-testid={interactive ? 'owner-crowd-slider' : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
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
            data-z={idx}
            data-testid={interactive ? `crowd-level-${idx}` : undefined}
            d={buildArcPath(180 - 45 * idx, 135 - 45 * idx)}
            fill={fill}
            stroke="#10142a"
            strokeWidth="2"
            style={interactive ? { cursor: 'pointer' } : undefined}
            onClick={
              interactive
                ? () => {
                    commitLevel(idx as CrowdLevel);
                  }
                : undefined
            }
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
        <FormattedMessage id={effectiveSubLabelId} />
      </span>
    </div>
  );
}
