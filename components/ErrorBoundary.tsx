'use client';

import {
  Component,
  type ErrorInfo,
  type ReactNode,
} from 'react';

import { apiUrl } from '@/lib/authedFetch';
import { recoverFromChunkLoadError } from '@/lib/resilience/loadRecovery';

type Props = {
  children: ReactNode;
};

type State = {
  hasError: boolean;
  errorId: string | null;
  recovering: boolean;
};

function makeErrorId(): string {
  try {
    return `err-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;
  } catch {
    return 'err-unknown';
  }
}

export default class ErrorBoundary extends Component<
  Props,
  State
> {
  state: State = {
    hasError: false,
    errorId: null,
    recovering: false,
  };

  static getDerivedStateFromError(_error: Error): State {
    return {
      hasError: true,
      errorId: makeErrorId(),
      recovering: false,
    };
  }

  componentDidCatch(
    error: Error,
    info: ErrorInfo
  ) {
    // A missing chunk after a deploy recovers on its own with one reload.
    // The helper has a cooldown, so a real failure still reaches the card.
    if (recoverFromChunkLoadError(error)) {
      this.setState({ recovering: true });
    }
    const errorId =
      this.state.errorId || makeErrorId();

    /*
     * Client-side logging is best-effort.
     *
     * Never allow error reporting itself to create another
     * application failure.
     */
    fetch(
      apiUrl('/api/log-client-error'),
      {
        method: 'POST',
        headers: {
          'Content-Type':
            'application/json',
        },
        body: JSON.stringify({
          errorId,
          message:
            error?.message ||
            'Unknown client error',
          stack:
            error?.stack || null,
          componentStack:
            info?.componentStack || null,
          url:
            typeof window !== 'undefined'
              ? window.location.href
              : null,
          userAgent:
            typeof navigator !==
            'undefined'
              ? navigator.userAgent
              : null,
        }),
        keepalive: true,
      }
    ).catch(() => {});
  }

  handleReload = () => {
    if (
      typeof window !==
      'undefined'
    ) {
      window.location.reload();
    }
  };

  handleGoHome = () => {
    if (
      typeof window !==
      'undefined'
    ) {
      window.location.assign('/');
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    if (this.state.recovering) {
      return (
        <main className="error-boundary-shell" role="status" aria-live="polite">
          <section className="error-boundary-card">
            <h1 className="error-boundary-title">Reloading Dokkit</h1>
            <p className="error-boundary-text">
              Dokkit is loading the current version. Your saved work is still safe.
            </p>
          </section>
        </main>
      );
    }

    return (
      <main
        className="error-boundary-shell"
        role="alert"
        aria-labelledby="error-boundary-title"
      >
        <section
          className="error-boundary-card"
        >
          <div
            className="error-boundary-kicker"
            aria-hidden="true"
          >
            Dokkit
          </div>

          <h1
            id="error-boundary-title"
            className="error-boundary-title"
          >
            Something didn't load right
          </h1>

          <p className="error-boundary-text">
            Dokkit could not show this screen. Your saved work is still safe.
            Reload Dokkit to try again. If it still fails, go to Today and open the
            screen again.
          </p>

          {this.state.errorId && (
            <p className="error-boundary-id">
              Reference: {this.state.errorId}
            </p>
          )}

          <div className="error-boundary-actions">
            <button
              type="button"
              className="btn btn-steel"
              onClick={this.handleReload}
            >
              Reload Dokkit
            </button>

            <button
              type="button"
              className="btn btn-quiet"
              onClick={this.handleGoHome}
            >
              Go to Today
            </button>
          </div>
        </section>
      </main>
    );
  }
}
