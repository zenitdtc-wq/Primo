import {
  DEFAULT_HOST_AVATAR_CONFIG,
  normalizeAvatarConfig,
  type HostAvatarConfig,
  type HostAvatarMode,
  type HostAvatarMood,
} from '@/lib/hostProfile';

export interface HostAvatarProps {
  mode?: HostAvatarMode;
  config?: Partial<HostAvatarConfig> | null;
  avatarUrl?: string | null;
  name?: string;
  mood?: HostAvatarMood;
  size?: number;
  className?: string;
  testId?: string;
}

const INK = '#10142a';

/**
 * Renders the host's chosen avatar:
 *  - 'svg': customizable flat-cartoon portrait in the exact style of `hostFace()` in public/demo/index.html
 *    with 4 moods (happy, wink, shock, lach = wink + open laughing mouth with teeth)
 *  - 'photo_cartoon' / 'photo_plain': circularly cropped uploaded photo (with SVG fallback if URL missing)
 */
export function HostAvatar({
  mode = 'svg',
  config,
  avatarUrl,
  name = '',
  mood,
  size = 72,
  className,
  testId,
}: HostAvatarProps) {
  const cfg = config ? normalizeAvatarConfig(config) : DEFAULT_HOST_AVATAR_CONFIG;
  const effectiveMood: HostAvatarMood = mood ?? cfg.defaultMood ?? 'happy';
  const initial = (name.trim()[0] ?? '?').toUpperCase();

  if ((mode === 'photo_popart' || mode === 'photo_cartoon' || mode === 'photo_plain') && avatarUrl) {
    return (
      <span
        className={`primo-hav primo-hav--photo${mode === 'photo_cartoon' || mode === 'photo_popart' ? ' primo-hav--cartoon-photo' : ''}${className ? ` ${className}` : ''}`}
        data-i={initial}
        data-mode={mode}
        data-testid={testId}
        style={{ width: size, height: size }}
      >
        <img
          src={avatarUrl}
          alt={name || ''}
          width={size}
          height={size}
          className="primo-hav-img"
          loading="lazy"
        />
      </span>
    );
  }

  const browStroke = cfg.eyebrows === 'thick' ? 3.8 : cfg.eyebrows === 'thin' ? 1.8 : 2.7;
  const hairHighlight = cfg.greyStreaks ? '#d7dbe0' : 'rgba(255,255,255,0.22)';

  return (
    <span
      className={`primo-hav primo-hav--svg${className ? ` ${className}` : ''}`}
      data-i={initial}
      data-mode="svg"
      data-mood={effectiveMood}
      data-testid={testId}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 100 100"
        width={size}
        height={size}
        aria-hidden="true"
        className="primo-hface"
      >
        {/* Warm circular backdrop */}
        <circle cx="50" cy="50" r="47" fill="var(--p-avatar-bg, #ffcb21)" stroke={INK} strokeWidth="3" />

        {/* Back hair layers (long / curly / wavy / bob / knot bun) */}
        {cfg.hairStyle === 'knot' && (
          <circle cx="50" cy="14" r="11" fill={cfg.hairColor} stroke={INK} strokeWidth="3" />
        )}
        {cfg.hairStyle === 'long' && (
          <path
            d="M20 48 C17 66 19 84 26 92 L74 92 C81 84 83 66 80 48 C78 24 66 18 50 18 C34 18 22 24 20 48 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'wavy' && (
          <path
            d="M21 44 C15 56 23 64 18 76 C22 86 30 91 34 92 L66 92 C70 91 78 86 82 76 C77 64 85 56 79 44 C76 22 65 18 50 18 C35 18 24 22 21 44 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'bob' && (
          <path
            d="M20 49 C18 66 22 76 30 78 L70 78 C78 76 82 66 80 49 C78 24 65 18 50 18 C35 18 22 24 20 49 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'curly' && (
          <g fill={cfg.hairColor} stroke={INK} strokeWidth="3">
            <circle cx="24" cy="40" r="11" />
            <circle cx="76" cy="40" r="11" />
            <circle cx="22" cy="56" r="9.5" />
            <circle cx="78" cy="56" r="9.5" />
            <circle cx="33" cy="24" r="11" />
            <circle cx="67" cy="24" r="11" />
            <circle cx="50" cy="19" r="12" />
          </g>
        )}

        {/* Shoulders & shirt */}
        <path
          d="M15 99 Q18 75 50 75 T85 99 Z"
          fill={cfg.shirtColor}
          stroke={INK}
          strokeWidth="3"
          strokeLinejoin="round"
        />

        {/* Collar style */}
        {cfg.collar === 'vneck' && (
          <path d="M38 78 L50 90 L62 78" fill="#ffffff" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
        )}
        {cfg.collar === 'round' && (
          <path d="M37 77 Q50 88 63 77" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
        )}
        {cfg.collar === 'zip' && (
          <>
            <path d="M40 76 L50 86 L60 76" fill="none" stroke={INK} strokeWidth="2.5" strokeLinejoin="round" />
            <line x1="50" y1="86" x2="50" y2="98" stroke={INK} strokeWidth="2.6" />
            <circle cx="50" cy="90" r="2.2" fill="#ffcb21" stroke={INK} strokeWidth="1.4" />
          </>
        )}
        {cfg.collar === 'collar' && (
          <>
            <path d="M37 77 L46 89 L50 83 L42 75 Z" fill="#ffffff" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M63 77 L54 89 L50 83 L58 75 Z" fill="#ffffff" stroke={INK} strokeWidth="2.2" strokeLinejoin="round" />
          </>
        )}

        {/* Ears */}
        <circle cx="23" cy="54" r="5" fill={cfg.skin} stroke={INK} strokeWidth="2.5" />
        <circle cx="77" cy="54" r="5" fill={cfg.skin} stroke={INK} strokeWidth="2.5" />

        {/* Head */}
        <ellipse cx="50" cy="52" rx="27" ry="29" fill={cfg.skin} stroke={INK} strokeWidth="3" />

        {/* Beard layers */}
        {cfg.beard === 'stubble' && (
          <path
            d="M25 57 C27 74 37 81 50 81 C63 81 73 74 75 57 C71 67 61 73 50 73 C39 73 29 67 25 57 Z"
            fill={cfg.hairColor}
            opacity="0.32"
          />
        )}
        {cfg.beard === 'short' && (
          <path
            d="M25 56 C27 74 37 81 50 81 C63 81 73 74 75 56 C70 65 62 69 50 69 C38 69 30 65 25 56 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        )}
        {cfg.beard === 'full' && (
          <path
            d="M24 54 C24 76 35 87 50 87 C65 87 76 76 76 54 C71 63 62 66 50 66 C38 66 29 63 24 54 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
        )}

        {/* Front hair layers */}
        {cfg.hairStyle === 'knot' && (
          <path
            d="M23 50 Q21 22 50 21 T77 50 Q71 36 50 35 T23 50 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'short' && (
          <path
            d="M23 47 C22 24 35 19 50 19 C65 19 78 24 77 47 C71 36 62 32 50 32 C38 32 29 36 23 47 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'quiff' && (
          <path
            d="M23 46 C22 28 31 15 52 15 C68 15 80 23 77 46 C72 34 61 31 48 33 C37 35 28 38 23 46 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {(cfg.hairStyle === 'long' || cfg.hairStyle === 'wavy' || cfg.hairStyle === 'bob') && (
          <path
            d="M23 48 C22 25 36 20 50 20 C64 20 78 25 77 48 C70 35 60 32 50 33 C40 34 30 37 23 48 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="3"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'curly' && (
          <path
            d="M25 41 Q33 32 42 36 Q50 29 58 36 Q67 32 75 41 Q70 25 50 24 Q30 25 25 41 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
        )}
        {cfg.hairStyle === 'bald' && (
          <path
            d="M36 28 Q45 24 55 27"
            stroke="rgba(255,255,255,0.65)"
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {/* Hair highlight or grey streaks */}
        {cfg.hairStyle !== 'bald' && (
          <>
            <path
              d="M39 27 Q48 31 60 27"
              stroke={hairHighlight}
              strokeWidth={cfg.greyStreaks ? '3.4' : '2.6'}
              strokeLinecap="round"
              fill="none"
            />
            {cfg.greyStreaks && (
              <>
                <path
                  d="M28 35 Q33 31 38 34"
                  stroke="#d7dbe0"
                  strokeWidth="3"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M62 34 Q67 31 72 35"
                  stroke="#d7dbe0"
                  strokeWidth="3"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            )}
          </>
        )}

        {/* Eyebrows */}
        <path
          d={effectiveMood === 'shock' ? 'M32 41 Q38 36 44 41' : 'M32 43 Q38 39 44 42'}
          stroke={INK}
          strokeWidth={browStroke}
          strokeLinecap="round"
          fill="none"
        />
        <path
          d={effectiveMood === 'shock' ? 'M56 41 Q62 36 68 41' : 'M56 42 Q62 39 68 43'}
          stroke={INK}
          strokeWidth={browStroke}
          strokeLinecap="round"
          fill="none"
        />

        {/* Eyes (4 moods: happy, wink, shock, lach = wink + open laugh mouth) */}
        {effectiveMood === 'shock' ? (
          <>
            <circle cx="38" cy="50" r="4.5" fill={INK} />
            <circle cx="62" cy="50" r="4.5" fill={INK} />
            <circle cx="36.6" cy="48.5" r="1.3" fill="#ffffff" />
            <circle cx="60.6" cy="48.5" r="1.3" fill="#ffffff" />
          </>
        ) : effectiveMood === 'wink' || effectiveMood === 'lach' ? (
          <>
            <path
              d="M33 50 Q38 45 43 50"
              stroke={INK}
              strokeWidth="3.2"
              fill="none"
              strokeLinecap="round"
            />
            <circle cx="62" cy="50" r="3.6" fill={INK} />
            <circle cx="60.8" cy="48.8" r="1.1" fill="#ffffff" />
          </>
        ) : (
          <>
            <path
              d="M33 51 Q38 45 43 51"
              stroke={INK}
              strokeWidth="3.2"
              fill="none"
              strokeLinecap="round"
            />
            <path
              d="M57 51 Q62 45 67 51"
              stroke={INK}
              strokeWidth="3.2"
              fill="none"
              strokeLinecap="round"
            />
          </>
        )}

        {/* Cheeks */}
        <circle cx="31" cy="60" r="4.8" fill="#f28b82" opacity="0.52" />
        <circle cx="69" cy="60" r="4.8" fill="#f28b82" opacity="0.52" />

        {/* Mustache */}
        {cfg.mustache === 'thin' && (
          <path
            d="M39 61 Q44 58 50 61 Q56 58 61 61"
            stroke={cfg.hairColor}
            strokeWidth="3"
            strokeLinecap="round"
            fill="none"
          />
        )}
        {cfg.mustache === 'full' && (
          <path
            d="M36 62 C40 56 46 57 50 60 C54 57 60 56 64 62 C59 64 54 63 50 62 C46 63 41 64 36 62 Z"
            fill={cfg.hairColor}
            stroke={INK}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        )}

        {/* Mouth (happy, wink, shock, lach = open laughing mouth with teeth) */}
        {effectiveMood === 'shock' ? (
          <ellipse cx="50" cy="69" rx="6" ry="7" fill="#7a1d1d" stroke={INK} strokeWidth="2.5" />
        ) : effectiveMood === 'lach' ? (
          <g>
            <path
              d="M36 63 Q50 62 64 63 C63 75 56 78 50 78 C44 78 37 75 36 63 Z"
              fill="#7a1d1d"
              stroke={INK}
              strokeWidth="2.6"
              strokeLinejoin="round"
            />
            <path
              d="M38 64 Q50 63.5 62 64 L61 68.5 L39 68.5 Z"
              fill="#ffffff"
              stroke={INK}
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path d="M43 74 Q50 71 57 74 Q50 77.5 43 74 Z" fill="#f28b82" />
          </g>
        ) : (
          <path
            d="M38 64 Q50 76 62 64 Z"
            fill="#ffffff"
            stroke={INK}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
        )}

        {/* Glasses */}
        {cfg.glasses === 'round' && (
          <g fill="rgba(255,255,255,0.18)" stroke={INK} strokeWidth="2.4">
            <circle cx="38" cy="50" r="8.5" />
            <circle cx="62" cy="50" r="8.5" />
            <line x1="46.5" y1="50" x2="53.5" y2="50" />
            <line x1="25" y1="49" x2="29.5" y2="50" />
            <line x1="70.5" y1="50" x2="75" y2="49" />
          </g>
        )}
        {cfg.glasses === 'square' && (
          <g fill="rgba(255,255,255,0.18)" stroke={INK} strokeWidth="2.4">
            <rect x="29" y="43" width="17.5" height="13.5" rx="3" />
            <rect x="53.5" y="43" width="17.5" height="13.5" rx="3" />
            <line x1="46.5" y1="49" x2="53.5" y2="49" />
            <line x1="24" y1="48" x2="29" y2="49" />
            <line x1="71" y1="49" x2="76" y2="48" />
          </g>
        )}
        {cfg.glasses === 'sunglasses' && (
          <g stroke={INK} strokeWidth="2.4">
            <rect x="28.5" y="43" width="18.5" height="13.5" rx="4" fill="#1d2238" />
            <rect x="53" y="43" width="18.5" height="13.5" rx="4" fill="#1d2238" />
            <line x1="47" y1="48" x2="53" y2="48" />
            <line x1="32" y1="46.5" x2="38" y2="53" stroke="rgba(255,255,255,0.45)" strokeWidth="1.8" />
            <line x1="56.5" y1="46.5" x2="62.5" y2="53" stroke="rgba(255,255,255,0.45)" strokeWidth="1.8" />
          </g>
        )}

        {/* Earrings */}
        {cfg.earrings === 'studs' && (
          <>
            <circle cx="23" cy="60" r="3" fill="#ffcb21" stroke={INK} strokeWidth="1.6" />
            <circle cx="77" cy="60" r="3" fill="#ffcb21" stroke={INK} strokeWidth="1.6" />
          </>
        )}
        {cfg.earrings === 'hoops' && (
          <>
            <circle cx="22.5" cy="63" r="4.5" fill="none" stroke="#ffcb21" strokeWidth="2.6" />
            <circle cx="22.5" cy="63" r="4.5" fill="none" stroke={INK} strokeWidth="0.9" />
            <circle cx="77.5" cy="63" r="4.5" fill="none" stroke="#ffcb21" strokeWidth="2.6" />
            <circle cx="77.5" cy="63" r="4.5" fill="none" stroke={INK} strokeWidth="0.9" />
          </>
        )}
      </svg>
    </span>
  );
}
