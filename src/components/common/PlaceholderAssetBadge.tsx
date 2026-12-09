import { Camera } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PlaceholderAssetBadgeProps {
  label?: string;
  tone?: 'dark' | 'light';
  className?: string;
}

/**
 * Explicitly marks temporary editorial visuals until actual Bajrang Bali Milk Suppliers
 * product photography is uploaded in production.
 */
export function PlaceholderAssetBadge({
  label = 'Temporary Visual · Official Photo Pending',
  tone = 'dark',
  className,
}: PlaceholderAssetBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium tracking-[0.08em] uppercase backdrop-blur-md select-none',
        tone === 'dark'
          ? 'bg-charcoal/70 text-ivory border border-ivory/15'
          : 'bg-ivory/90 text-charcoal border border-charcoal/15',
        className
      )}
      title="Temporary visual placeholder used until official product photography is provided."
    >
      <Camera className="h-3 w-3 text-gold shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
