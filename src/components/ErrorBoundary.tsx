import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { error: Error | null; copied: boolean };

/**
 * Shows a "Reload" screen when something below it crashes, instead of a blank page. App.tsx wraps
 * each page in one (keyed by path, so moving to another page clears it); main.tsx wraps the whole
 * app in another as the last resort. Saved data is untouched: it lives in IndexedDB, not in React.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, copied: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('The Grimoire crashed:', error, info.componentStack);
  }

  private details() {
    const e = this.state.error;
    return [`${e?.name}: ${e?.message}`, e?.stack, `Page: ${window.location.href}`, `Browser: ${navigator.userAgent}`]
      .filter(Boolean)
      .join('\n');
  }

  private copy = () => {
    void navigator.clipboard?.writeText(this.details()).then(() => this.setState({ copied: true }), () => undefined);
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <h2>Something went wrong</h2>
        <p>This page hit an error and stopped. Your decks and collection are still saved on this device.</p>
        <p className="muted small crash-message">{error.message}</p>
        <div className="crash-actions">
          <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
          <button className="btn" onClick={this.copy}>{copied ? 'Copied' : 'Copy error details'}</button>
        </div>
      </div>
    );
  }
}

/** Throws on render. Reached at #/crash-test, so the crash screen can be checked by hand and in tests. */
export function CrashTest(): never {
  throw new Error('Crash test: this error was thrown on purpose.');
}
