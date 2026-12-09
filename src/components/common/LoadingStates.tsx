import { cn } from '@/lib/utils';

interface LoadingSpinnerProps {
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

const spinnerSizes = {
  sm: 'h-4 w-4 border-[1.75px]',
  md: 'h-7 w-7 border-2',
  lg: 'h-11 w-11 border-2',
};

export function LoadingSpinner({ size = 'md', label, className }: LoadingSpinnerProps) {
  return (
    <div className={cn('inline-flex flex-col items-center justify-center gap-3', className)} role="status">
      <div
        className={cn(
          'rounded-full border-forest/20 border-t-forest animate-spin',
          spinnerSizes[size]
        )}
      />
      {label ? (
        <span className="text-xs uppercase tracking-[0.2em] text-charcoal-muted">{label}</span>
      ) : (
        <span className="sr-only">Loading</span>
      )}
    </div>
  );
}

export function PageLoader({ message = 'Preparing Dairy House' }: { message?: string }) {
  return (
    <div className="min-h-[60vh] flex flex-col items-center justify-center px-6 py-20 bg-ivory">
      <LoadingSpinner size="lg" label={message} />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn('animate-pulse rounded-2xl bg-ivory-deep/75', className)}
      aria-hidden="true"
    />
  );
}
