import { useEffect, useState } from 'react';
import { useIntl } from 'react-intl';

export interface VenueEmblemProps {
  name: string;
  logoUrl?: string | null;
  size?: 'sm' | 'md';
  className?: string;
}

function resolveInitialLetter(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'P';
  const match = cleaned.match(/[\p{L}\p{N}]/u);
  const ch = match?.[0] ?? cleaned.charAt(0);
  return (ch || 'P').toUpperCase();
}

/**
 * Venue emblem slot rendered before the venue name in /me, Studio header, /zaak header,
 * and the venue picker dropdown.
 * - Shows `venues.logo_url` when available and valid.
 * - Falls back to a neutral glass monogram (first letter, muted ink on glass, thin border) —
 *   no brightly colored letter blocks.
 */
export function VenueEmblem({
  name,
  logoUrl,
  size = 'md',
  className = '',
}: VenueEmblemProps) {
  const intl = useIntl();
  const trimmedUrl = typeof logoUrl === 'string' ? logoUrl.trim() : '';
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [trimmedUrl]);

  const sizeClass = size === 'sm' ? 'primo-emblem--sm' : 'primo-emblem--md';

  if (trimmedUrl && !imgFailed) {
    return (
      <span
        className={`primo-emblem primo-emblem--img ${sizeClass}${className ? ` ${className}` : ''}`}
        data-testid="venue-emblem"
        title={intl.formatMessage({ id: 'me.venueEmblemAlt' }, { venue: name })}
      >
        <img
          src={trimmedUrl}
          alt={intl.formatMessage({ id: 'me.venueEmblemAlt' }, { venue: name })}
          loading="lazy"
          decoding="async"
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }

  return (
    <span
      className={`primo-emblem primo-emblem--mono ${sizeClass}${className ? ` ${className}` : ''}`}
      data-testid="venue-monogram"
      title={intl.formatMessage({ id: 'me.venueNoEmblem' })}
      aria-hidden="true"
    >
      {resolveInitialLetter(name)}
    </span>
  );
}
