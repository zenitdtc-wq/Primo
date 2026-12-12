import { useState } from 'react';
import { FormattedMessage } from 'react-intl';

type DeckMode = 'venue' | 'dream';

const CARD_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/**
 * Ontdek Primo — "Negen vragen, negen kaarten." (PRIMO_SPEC.md §11.2, design/landing/ontdek.html).
 * - Two decks behind a toggle: "Ik heb een zaak" / "Ik heb een droom" (9 cards each).
 * - Real <button aria-pressed> per card; CSS 3D flip with instant swap under prefers-reduced-motion.
 * - Both front and back text are always in the prerendered HTML so search engines read both sides.
 */
export function OntdekDeck() {
  const [mode, setMode] = useState<DeckMode>('venue');
  const [openByMode, setOpenByMode] = useState<Record<DeckMode, Record<number, boolean>>>({
    venue: {},
    dream: {},
  });
  const [seenByMode, setSeenByMode] = useState<Record<DeckMode, Record<number, boolean>>>({
    venue: {},
    dream: {},
  });

  const openMap = openByMode[mode];
  const seenMap = seenByMode[mode];
  const seenCount = Object.values(seenMap).filter(Boolean).length;
  const allOpen = CARD_NUMBERS.every((n) => Boolean(openMap[n]));

  const toggleCard = (num: number) => {
    setOpenByMode((prev) => ({
      ...prev,
      [mode]: { ...prev[mode], [num]: !prev[mode][num] },
    }));
    setSeenByMode((prev) => ({
      ...prev,
      [mode]: { ...prev[mode], [num]: true },
    }));
  };

  const toggleAll = () => {
    const nextOpen: Record<number, boolean> = {};
    const nextSeen: Record<number, boolean> = { ...seenMap };
    for (const n of CARD_NUMBERS) {
      nextOpen[n] = !allOpen;
      if (!allOpen) nextSeen[n] = true;
    }
    setOpenByMode((prev) => ({ ...prev, [mode]: nextOpen }));
    if (!allOpen) {
      setSeenByMode((prev) => ({ ...prev, [mode]: nextSeen }));
    }
  };

  return (
    <section id="ontdek" className="primo-lp-section primo-lp-section--cream">
      <div className="primo-lp-container primo-stack" style={{ gap: 28 }}>
        <div className="primo-lp-deck-header">
          <div className="primo-stack" style={{ gap: 10, maxWidth: '34em' }}>
            <p className="primo-lp-kicker">
              <FormattedMessage id="landing.deck.kicker" />
            </p>
            <h2 className="primo-lp-h2">
              <FormattedMessage id="landing.deck.title" />
            </h2>
            <p className="primo-lp-lead">
              <FormattedMessage
                id={mode === 'venue' ? 'landing.deck.introVenue' : 'landing.deck.introDream'}
              />
            </p>
            <div className="primo-lp-pill-toggle" role="group">
              <button
                type="button"
                className={`primo-lp-pill-btn${mode === 'venue' ? ' primo-lp-pill-btn--active' : ''}`}
                data-testid="deck-toggle-venue"
                aria-pressed={mode === 'venue'}
                onClick={() => setMode('venue')}
              >
                <FormattedMessage id="landing.deck.toggleVenue" />
              </button>
              <button
                type="button"
                className={`primo-lp-pill-btn${mode === 'dream' ? ' primo-lp-pill-btn--active' : ''}`}
                data-testid="deck-toggle-dream"
                aria-pressed={mode === 'dream'}
                onClick={() => setMode('dream')}
              >
                <FormattedMessage id="landing.deck.toggleDream" />
              </button>
            </div>
          </div>

          <div className="primo-lp-deck-controls">
            <span className="primo-lp-deck-seen" data-testid="deck-seen-count">
              <FormattedMessage id="landing.deck.seen" values={{ count: seenCount }} />
            </span>
            <button
              type="button"
              className="primo-lp-btn primo-lp-btn--dark"
              data-testid="deck-flip-all"
              onClick={toggleAll}
            >
              <FormattedMessage id={allOpen ? 'landing.deck.flipBack' : 'landing.deck.flipAll'} />
            </button>
          </div>
        </div>

        <div className="primo-lp-deck-grid">
          {CARD_NUMBERS.map((num) => {
            const isOpen = Boolean(openMap[num]);
            const prefix = mode === 'venue' ? `landing.deck.venue${num}` : `landing.deck.dream${num}`;
            return (
              <button
                key={`${mode}-${num}`}
                type="button"
                className="primo-lp-flip-card"
                data-testid={`deck-card-${num}`}
                aria-pressed={isOpen}
                onClick={() => toggleCard(num)}
              >
                <span className={`primo-lp-flip-inner${isOpen ? ' primo-lp-flip-inner--open' : ''}`}>
                  <span className="primo-lp-flip-face primo-lp-flip-front">
                    <span className="primo-lp-flip-num">{String(num).padStart(2, '0')}</span>
                    <span className="primo-lp-flip-q">
                      <FormattedMessage id={`${prefix}Q`} />
                    </span>
                    <span className="primo-lp-flip-hint">
                      <FormattedMessage id="landing.deck.tapToFlip" />
                    </span>
                  </span>
                  <span className="primo-lp-flip-face primo-lp-flip-back">
                    <span className="primo-lp-flip-title">
                      <FormattedMessage id={`${prefix}Title`} />
                    </span>
                    <span className="primo-lp-flip-a">
                      <FormattedMessage id={`${prefix}A`} />
                    </span>
                    <span className="primo-lp-flip-ex">
                      <FormattedMessage id={`${prefix}Ex`} />
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
