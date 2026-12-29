import { AlertCircle, CheckCircle2, Inbox, X } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from './Button.tsx';

export function LoadingState({
  label = 'Loading data...',
  variant = 'default',
}: {
  label?: string;
  variant?: 'default' | 'cards' | 'list';
}) {
  if (variant === 'cards') {
    return (
      <div className="space-y-4" aria-busy="true" aria-label={label}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="glass-surface rounded-xl p-6 space-y-4"
            >
              <div className="flex items-center gap-3.5">
                <div className="h-12 w-12 rounded-xl bg-white/[0.07] animate-pulse shrink-0" />
                <div className="space-y-2 flex-1">
                  <div className="h-4 w-36 rounded bg-white/[0.09] animate-pulse" />
                  <div className="h-3 w-48 rounded bg-white/[0.05] animate-pulse" />
                </div>
              </div>
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="h-3 w-full rounded bg-white/[0.06] animate-pulse" />
                <div className="h-3 w-3/4 rounded bg-white/[0.04] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
        <p className="text-xs text-[#A1A1AA]">{label}</p>
      </div>
    );
  }

  if (variant === 'list') {
    return (
      <div
        className="glass-surface rounded-xl p-6 space-y-4"
        aria-busy="true"
        aria-label={label}
      >
        {[0, 1, 2].map((idx) => (
          <div
            key={idx}
            className="flex items-center justify-between gap-4 py-2 border-b border-white/10 last:border-b-0"
          >
            <div className="space-y-2 flex-1">
              <div className="h-4 w-44 rounded bg-white/[0.09] animate-pulse" />
              <div className="h-3 w-64 max-w-full rounded bg-white/[0.05] animate-pulse" />
            </div>
            <div className="h-8 w-20 rounded-lg bg-white/[0.07] animate-pulse shrink-0" />
          </div>
        ))}
        <p className="text-xs text-[#A1A1AA]">{label}</p>
      </div>
    );
  }

  return (
    <div
      className="glass-surface rounded-xl p-6 sm:p-8 space-y-4"
      aria-busy="true"
      aria-label={label}
    >
      <div className="h-4 w-40 rounded bg-white/[0.09] animate-pulse" />
      <div className="space-y-2.5">
        <div className="h-3 w-full rounded bg-white/[0.06] animate-pulse" />
        <div className="h-3 w-4/5 rounded bg-white/[0.05] animate-pulse" />
      </div>
      <p className="text-xs text-[#A1A1AA]">{label}</p>
    </div>
  );
}

export function SuccessBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-xl bg-emerald-950/35 backdrop-blur-md border border-emerald-500/35 px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-sm text-emerald-200"
    >
      <span className="inline-flex items-center gap-2.5 min-w-0">
        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
        <span className="break-words">{message}</span>
      </span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="h-8 w-8 shrink-0 inline-flex items-center justify-center rounded-lg text-emerald-300 hover:text-emerald-100 hover:bg-emerald-900/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="glass-surface rounded-xl p-8 sm:p-10 text-center space-y-3">
      <div className="mx-auto h-10 w-10 rounded-lg bg-[#111827]/90 border border-white/10 flex items-center justify-center text-[#A1A1AA]">
        <Inbox className="h-5 w-5" />
      </div>
      <h3 className="font-display text-base font-semibold text-[#FFFFFF]">{title}</h3>
      <p className="max-w-md mx-auto text-sm text-[#A1A1AA]">{description}</p>
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-xl bg-red-950/35 backdrop-blur-md border border-red-500/35 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3 min-w-0">
        <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-red-200">{title}</h3>
          <p className="mt-1 text-sm text-red-300/90 break-words">{message}</p>
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Try Again
        </Button>
      )}
    </div>
  );
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, errorMessage: error.message || 'Unexpected application error' };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('DevConnect Pro ErrorBoundary:', error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#000000] flex items-center justify-center p-6">
          <div className="max-w-lg w-full">
            <ErrorState
              title="Application Error"
              message={this.state.errorMessage}
              onRetry={() => this.setState({ hasError: false, errorMessage: '' })}
            />
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
