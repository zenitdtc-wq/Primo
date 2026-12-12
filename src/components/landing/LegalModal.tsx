import { useEffect } from 'react';
import { FormattedMessage } from 'react-intl';
import type { PublicCompanyContact } from '@/lib/frontpage';

export type LegalModalKind = 'privacy' | 'terms' | 'cookies' | null;

export interface LegalModalProps {
  kind: LegalModalKind;
  company: PublicCompanyContact;
  onClose: () => void;
}

export function LegalModal({ kind, company, onClose }: LegalModalProps) {
  useEffect(() => {
    if (!kind) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kind, onClose]);

  if (!kind) return null;

  const titleId =
    kind === 'cookies'
      ? 'landing.cookieSettings'
      : kind === 'privacy'
        ? 'landing.privacyPolicy'
        : 'landing.terms';

  return (
    <div
      className="primo-lp-modal-backdrop"
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="primo-legal-modal-title"
        className="primo-lp-modal"
        data-testid="legal-modal"
      >
        <div className="primo-lp-modal-header">
          <h2 id="primo-legal-modal-title" className="primo-lp-h3" style={{ margin: 0 }}>
            <FormattedMessage id={titleId} />
          </h2>
          <button
            type="button"
            className="primo-lp-btn primo-lp-btn--outline"
            onClick={onClose}
          >
            <FormattedMessage id="common.close" />
          </button>
        </div>

        <div className="primo-stack" style={{ gap: 12 }}>
          {kind === 'cookies' && (
            <>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="privacy.cookieInfo" />
              </p>
              <div className="primo-lp-modal-note">
                <strong>
                  <FormattedMessage id="landing.cookiesNecessaryTitle" />
                </strong>
                <p style={{ margin: '4px 0 0' }}>
                  <FormattedMessage id="landing.cookiesNecessaryBody" />
                </p>
              </div>
              <div className="primo-lp-modal-note">
                <strong>
                  <FormattedMessage id="landing.cookiesAnalyticsTitle" />
                </strong>
                <p style={{ margin: '4px 0 0' }}>
                  <FormattedMessage id="landing.cookiesAnalyticsBody" />
                </p>
              </div>
            </>
          )}

          {kind === 'privacy' && (
            <>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.legalPrivacyIntro" />
              </p>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.legalPendingNote" />
              </p>
            </>
          )}

          {kind === 'terms' && (
            <>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.legalTermsIntro" />
              </p>
              <p style={{ margin: 0 }}>
                <FormattedMessage id="landing.legalPendingNote" />
              </p>
            </>
          )}

          <div className="primo-lp-modal-note" style={{ fontSize: 14 }}>
            <div>
              <strong>
                <FormattedMessage id="landing.tradeName" />
              </strong>
            </div>
            <div>{company.address}</div>
            <div>
              <FormattedMessage
                id="landing.companyNumber"
                values={{ number: company.vat_number }}
              />
            </div>
            <div>
              {company.contact_name} · {company.phone}
              {company.contact_email ? ` · ${company.contact_email}` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
