import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from './Button';

interface ErrorStateProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Something interrupted this view',
  message = 'We encountered an unexpected issue while rendering this section. Please refresh or return to the homepage.',
  onRetry,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="mx-auto max-w-xl rounded-3xl border border-charcoal/12 bg-cream p-8 sm:p-10 text-center shadow-xs"
    >
      <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-forest/8 text-forest">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="font-serif text-2xl sm:text-3xl text-charcoal">{title}</h3>
      <p className="mt-3 text-sm leading-relaxed text-charcoal-muted">{message}</p>
      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        {onRetry && (
          <Button variant="primary" size="sm" onClick={onRetry} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>
            Try Again
          </Button>
        )}
        <Button variant="outline" size="sm" to="/">
          Return Home
        </Button>
      </div>
    </div>
  );
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-ivory px-6 py-20">
          <ErrorState
            onRetry={() => {
              this.setState({ hasError: false });
              window.location.reload();
            }}
          />
        </div>
      );
    }

    return this.props.children;
  }
}
