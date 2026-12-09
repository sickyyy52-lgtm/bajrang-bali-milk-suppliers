import { useState } from 'react';
import { Database, X } from 'lucide-react';
import { isSupabaseConfigured } from '@/lib/supabase/client';

/**
 * Shown strictly when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are missing from .env.
 * Disappears automatically once Supabase credentials are configured.
 */
export function SupabaseStatusNotice() {
  const [dismissed, setDismissed] = useState(false);

  if (isSupabaseConfigured || dismissed) return null;

  return (
    <div className="relative z-[60] bg-forest-deep text-ivory border-b border-gold/25 px-4 py-2.5 text-xs">
      <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Database className="h-3.5 w-3.5 text-gold shrink-0" aria-hidden="true" />
          <p className="text-ivory/90">
            <strong className="font-semibold text-gold-light">Backend Configuration Pending:</strong>{' '}
            Add <code className="rounded bg-ivory/10 px-1.5 py-0.5 font-mono text-[11px]">VITE_SUPABASE_URL</code> and{' '}
            <code className="rounded bg-ivory/10 px-1.5 py-0.5 font-mono text-[11px]">VITE_SUPABASE_ANON_KEY</code> in{' '}
            <code className="font-mono text-[11px]">.env</code> and run{' '}
            <code className="font-mono text-[11px]">supabase/migrations/*.sql</code> to activate live authentication, admin pricing, inventory, and checkout.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss configuration banner"
          className="rounded-full p-1 text-ivory/65 hover:bg-ivory/10 hover:text-ivory cursor-pointer shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
