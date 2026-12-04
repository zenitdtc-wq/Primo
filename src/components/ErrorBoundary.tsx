import { Component, type ErrorInfo, type ReactNode } from 'react';
import { FormattedMessage } from 'react-intl';
import { captureError } from '@/lib/monitoring';

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { hasError: false };

  static getDerivedStateFromError(): BoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    captureError(error, { componentStack: info.componentStack });
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="primo-shell" style={{ padding: 24 }}>
          <section className="primo-card" role="alert">
            <h1>
              <FormattedMessage id="errors.generic" />
            </h1>
            <button
              type="button"
              className="primo-btn primo-btn-primary"
              onClick={() => window.location.reload()}
            >
              <FormattedMessage id="common.retry" />
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
