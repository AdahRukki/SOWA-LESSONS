import { Component, Suspense, type ReactNode } from 'react';

// A connection failure while loading a split bundle must leave the surrounding
// navigation and recovery actions available.
export class DeferredView extends Component<{ children: ReactNode; label: string; back?: () => void }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    const { label, children, back } = this.props;
    if (this.state.failed)
      return (
        <div className="studio-recovery problem" role="alert">
          <p>Could not open {label}. Check your connection and reload when your changes are saved.</p>
          <div className="recovery-actions">
            {back && <button onClick={back}>Back to subjects</button>}
            <button onClick={() => location.reload()}>Reload Studio</button>
          </div>
        </div>
      );
    return (
      <Suspense
        fallback={
          <p className="studio-recovery" role="status">
            Opening {label}…
          </p>
        }
      >
        {children}
      </Suspense>
    );
  }
}
