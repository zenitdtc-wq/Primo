import { useId } from 'react';
import { useLook } from '@/components/looks/LookProvider';
import { resolveSectorMotifKey, type SectorMotifKey } from '@/lib/sectorMotifs';

export interface CounterShelfProps {
  categorySlug?: string | null;
  businessType?: string | null;
  testId?: string;
}

function ShelfPropsSvg({ motif }: { motif: SectorMotifKey }) {
  const uid = useId();
  const cupId = `${uid}-cb`;
  const coffeeId = `${uid}-cf`;
  const beerId = `${uid}-bg`;
  const loafId = `${uid}-lf`;

  if (motif === 'bakker' || motif === 'broodjeszaak') {
    return (
      <>
        <svg
          className="primo-shelf-prop primo-shelf-prop--left"
          width="104"
          height="84"
          viewBox="0 0 130 105"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={loafId} x1="0" x2="1">
              <stop offset="0" stopColor="#f6d297" />
              <stop offset="0.5" stopColor="#d9944a" />
              <stop offset="1" stopColor="#9c5a1e" />
            </linearGradient>
          </defs>
          <ellipse cx="64" cy="96" rx="50" ry="6" fill="rgba(16,20,42,.3)" />
          <path
            d="M18 90c0-32 22-50 48-50s48 18 48 50z"
            fill={`url(#${loafId})`}
            stroke="#10142a"
            strokeWidth="2.5"
          />
          <path
            d="M40 60q8-10 16 0M60 56q8-10 16 0M80 60q8-10 16 0"
            stroke="#7a3b1e"
            strokeWidth="3.5"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
        <svg
          className="primo-shelf-prop primo-shelf-prop--right"
          width="84"
          height="78"
          viewBox="0 0 110 100"
          aria-hidden="true"
        >
          <ellipse cx="55" cy="92" rx="40" ry="5" fill="rgba(16,20,42,.3)" />
          <path
            d="M16 74c14-34 64-34 78 0-16 14-62 14-78 0z"
            fill="#f0b454"
            stroke="#10142a"
            strokeWidth="2.5"
          />
          <path
            d="M36 56l4 24M55 50v30M74 56l-4 24"
            stroke="#10142a"
            strokeWidth="2"
            fill="none"
          />
        </svg>
      </>
    );
  }

  if (motif === 'kapper') {
    return (
      <>
        <svg
          className="primo-shelf-prop primo-shelf-prop--left"
          width="90"
          height="90"
          viewBox="0 0 110 110"
          aria-hidden="true"
        >
          <ellipse cx="54" cy="100" rx="34" ry="5" fill="rgba(16,20,42,.3)" />
          <circle cx="34" cy="76" r="14" fill="#ffcb21" stroke="#10142a" strokeWidth="3" />
          <circle cx="72" cy="76" r="14" fill="#ffcb21" stroke="#10142a" strokeWidth="3" />
          <path
            d="M42 64L74 20M64 64L32 20"
            stroke="#10142a"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M42 64L74 20M64 64L32 20"
            stroke="#e9edf2"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
        <svg
          className="primo-shelf-prop primo-shelf-prop--right"
          width="74"
          height="92"
          viewBox="0 0 90 112"
          aria-hidden="true"
        >
          <ellipse cx="45" cy="104" rx="28" ry="5" fill="rgba(16,20,42,.3)" />
          <rect
            x="24"
            y="20"
            width="42"
            height="78"
            rx="12"
            fill="#ffffff"
            stroke="#10142a"
            strokeWidth="3"
          />
          <path d="M24 38l42-14v12L24 50z" fill="#2f6fe0" />
          <path d="M24 62l42-14v12L24 74z" fill="#e0302a" />
          <path d="M24 84l42-14v12L24 96z" fill="#2f6fe0" />
        </svg>
      </>
    );
  }

  if (motif === 'winkel' || motif === 'kaas_wijn') {
    return (
      <>
        <svg
          className="primo-shelf-prop primo-shelf-prop--left"
          width="90"
          height="94"
          viewBox="0 0 110 116"
          aria-hidden="true"
        >
          <ellipse cx="55" cy="108" rx="38" ry="5" fill="rgba(16,20,42,.3)" />
          <path
            d="M36 42v-8a19 19 0 0 1 38 0v8"
            fill="none"
            stroke="#10142a"
            strokeWidth="4"
          />
          <path
            d="M22 42h66l-5 60H27z"
            fill="#fff4d6"
            stroke="#10142a"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path
            d="M55 60l4 8 9 1-6.5 6 1.5 9-8-4.5-8 4.5 1.5-9-6.5-6 9-1z"
            fill="#ffcb21"
            stroke="#10142a"
            strokeWidth="2"
          />
        </svg>
        <svg
          className="primo-shelf-prop primo-shelf-prop--right"
          width="76"
          height="92"
          viewBox="0 0 96 116"
          aria-hidden="true"
        >
          <ellipse cx="48" cy="108" rx="30" ry="5" fill="rgba(16,20,42,.3)" />
          <rect
            x="24"
            y="26"
            width="48"
            height="14"
            rx="4"
            fill="#7a3b1e"
            stroke="#10142a"
            strokeWidth="2.5"
          />
          <rect
            x="20"
            y="40"
            width="56"
            height="62"
            rx="12"
            fill="#f2b632"
            stroke="#10142a"
            strokeWidth="2.5"
          />
          <rect
            x="32"
            y="58"
            width="32"
            height="22"
            rx="4"
            fill="#ffffff"
            stroke="#10142a"
            strokeWidth="2"
          />
        </svg>
      </>
    );
  }

  // Default & Café / Bar / Restaurant: 3D shaded coffee cup + beer glass (demo CUP + BEER)
  return (
    <>
      <svg
        className="primo-shelf-prop primo-shelf-prop--left"
        width="104"
        height="96"
        viewBox="0 0 130 120"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={cupId} x1="0" x2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.55" stopColor="#ece6dc" />
            <stop offset="1" stopColor="#a99f90" />
          </linearGradient>
          <radialGradient id={coffeeId} cx="0.4" cy="0.4" r="0.7">
            <stop offset="0" stopColor="#b07040" />
            <stop offset="0.6" stopColor="#5a2f16" />
            <stop offset="1" stopColor="#2b160a" />
          </radialGradient>
        </defs>
        <ellipse cx="62" cy="112" rx="52" ry="6" fill="rgba(16,20,42,.35)" />
        <ellipse cx="62" cy="102" rx="54" ry="12" fill="#f3efe8" stroke="#10142a" strokeWidth="2" />
        <path
          d="M98 52c20-2 22 26 0 30"
          fill="none"
          stroke="#10142a"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <path
          d="M98 52c20-2 22 26 0 30"
          fill="none"
          stroke={`url(#${cupId})`}
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M28 40h70l-6 50a10 10 0 0 1-10 8H44a10 10 0 0 1-10-8z"
          fill={`url(#${cupId})`}
          stroke="#10142a"
          strokeWidth="2"
        />
        <ellipse
          cx="63"
          cy="40"
          rx="35"
          ry="9"
          fill={`url(#${coffeeId})`}
          stroke="#10142a"
          strokeWidth="2"
        />
        <path
          d="M38 50c2 14 4 26 8 38"
          stroke="rgba(255,255,255,.95)"
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
        <path
          d="M52 26q6-8 0-16M66 26q6-8 0-16"
          stroke="rgba(255,255,255,.85)"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
      </svg>
      <svg
        className="primo-shelf-prop primo-shelf-prop--right"
        width="72"
        height="112"
        viewBox="0 0 96 150"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={beerId} x1="0" x2="1">
            <stop offset="0" stopColor="#c46d0d" />
            <stop offset="0.25" stopColor="#ffd46a" />
            <stop offset="0.55" stopColor="#f2a524" />
            <stop offset="1" stopColor="#9a5208" />
          </linearGradient>
        </defs>
        <ellipse cx="48" cy="145" rx="34" ry="5" fill="rgba(16,20,42,.35)" />
        <path
          d="M16 40h64l-6 96a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6z"
          fill={`url(#${beerId})`}
          stroke="#10142a"
          strokeWidth="2"
        />
        <path
          d="M30 52l3 80"
          stroke="rgba(255,250,220,.45)"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M23 50l4 84"
          stroke="rgba(255,255,255,.85)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d="M72 52l-5 84"
          stroke="rgba(90,40,0,.35)"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="56" cy="110" r="2.2" fill="#fff" opacity="0.8" />
        <circle cx="60" cy="92" r="1.7" fill="#fff" opacity="0.8" />
        <circle cx="52" cy="76" r="1.5" fill="#fff" opacity="0.8" />
        <path
          d="M12 42c-4-12 8-20 16-14 2-12 20-14 24-4 6-8 22-4 22 8 10 2 10 14 2 16H16c-6 0-8-4-4-6z"
          fill="#fbf7f0"
          stroke="#10142a"
          strokeWidth="2"
        />
      </svg>
    </>
  );
}

/**
 * Decorative counter shelf closing ownerHome() & About pages (public/demo/index.html `.tb .shelf`).
 * Strictly rendered ONLY in the Speels (Cartoon) Look — returns null in all serious/rust/sober Looks.
 */
export function CounterShelf({
  categorySlug = null,
  businessType = null,
  testId = 'owner-counter-shelf',
}: CounterShelfProps) {
  const { look } = useLook();
  if (look.slug !== 'cartoon') {
    return null;
  }

  const motif = resolveSectorMotifKey(categorySlug, businessType);

  return (
    <div className="primo-counter-shelf" data-testid={testId} aria-hidden="true">
      <div className="primo-counter-shelf-plank" />
      <ShelfPropsSvg motif={motif} />
    </div>
  );
}
