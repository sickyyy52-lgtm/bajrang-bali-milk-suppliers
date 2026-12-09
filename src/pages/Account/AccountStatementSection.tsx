import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  FileText,
  IndianRupee,
  Printer,
  Receipt,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { fetchLedgerEntries } from '@/services/deliveryLedgerService';
import { useBusinessSettings } from '@/hooks/useCatalog';
import { Button } from '@/components/common/Button';
import { Skeleton } from '@/components/common/LoadingStates';
import { formatDateShort, formatInr } from '@/lib/formatters';
import { cn } from '@/lib/utils';
import { isSupabaseConfigured } from '@/lib/supabase/client';

function toIsoDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function AccountStatementPage() {
  const { user } = useAuth();
  const { data: settings } = useBusinessSettings();

  const today = useMemo(() => new Date(), []);
  const ninetyDaysAgo = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 90);
    return d;
  }, []);

  const [fromIso, setFromIso] = useState(() => toIsoDate(ninetyDaysAgo));
  const [toIso, setToIso] = useState(() => toIsoDate(today));

  const {
    data: entries = [],
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ['customer-ledger', user?.id, fromIso, toIso],
    queryFn: () =>
      fetchLedgerEntries({
        fromIso,
        toIso,
        customerId: user!.id,
        paymentStatus: 'all',
      }),
    enabled: Boolean(user?.id) && isSupabaseConfigured,
  });

  // Running balance is computed chronologically (entries arrive newest-first)
  const chronological = useMemo(
    () =>
      [...entries].sort(
        (a, b) =>
          a.entry_date.localeCompare(b.entry_date) || a.created_at.localeCompare(b.created_at)
      ),
    [entries]
  );

  const totalBilled = useMemo(
    () => entries.reduce((sum, e) => sum + e.total_amount, 0),
    [entries]
  );
  const totalPaid = useMemo(
    () => entries.reduce((sum, e) => sum + e.amount_paid, 0),
    [entries]
  );
  const outstanding = Math.max(0, totalBilled - totalPaid);

  const handlePrint = () => {
    if (entries.length === 0) {
      toast.info('Nothing to print yet — no ledger entries in this range.');
      return;
    }
    window.print();
  };

  if (!isSupabaseConfigured) {
    return (
      <div className="rounded-3xl border border-charcoal/10 bg-cream p-8 text-center">
        <FileText className="mx-auto h-10 w-10 text-charcoal-muted" />
        <h2 className="mt-3 font-serif text-2xl text-charcoal">Statement unavailable</h2>
        <p className="mt-1 text-sm text-charcoal-muted">
          Your account statement is available once the store connects its database.
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-3xl border border-red-200 bg-red-50 p-8 text-center">
        <FileText className="mx-auto h-10 w-10 text-red-400" />
        <h2 className="mt-3 font-serif text-2xl text-charcoal">Could not load your statement</h2>
        <p className="mt-1 text-sm text-charcoal-muted">
          {error instanceof Error ? error.message : 'Please try again in a moment.'}
        </p>
      </div>
    );
  }

  let running = 0;

  return (
    <div className="space-y-6">
      {/* On-screen controls (hidden when printing) */}
      <div className="print:hidden flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
            Account Statement
          </p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            My Statement
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Every milk delivery and order billed to your account, with running balance.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={handlePrint}>
          <Printer className="h-4 w-4" />
          <span>Print Statement</span>
        </Button>
      </div>

      <div className="print:hidden grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-charcoal/10 bg-cream p-4">
          <div className="flex items-center gap-2 text-charcoal-muted">
            <IndianRupee className="h-4 w-4" />
            <p className="text-[10px] font-semibold uppercase tracking-wider">Billed</p>
          </div>
          <p className="mt-2 font-serif text-2xl text-charcoal">{formatInr(totalBilled)}</p>
        </div>
        <div className="rounded-2xl border border-charcoal/10 bg-cream p-4">
          <div className="flex items-center gap-2 text-charcoal-muted">
            <Wallet className="h-4 w-4" />
            <p className="text-[10px] font-semibold uppercase tracking-wider">Paid</p>
          </div>
          <p className="mt-2 font-serif text-2xl text-forest">{formatInr(totalPaid)}</p>
        </div>
        <div
          className={cn(
            'rounded-2xl border p-4',
            outstanding > 0 ? 'border-gold-deep/40 bg-gold/10' : 'border-forest/25 bg-forest/5'
          )}
        >
          <div className="flex items-center gap-2 text-charcoal-muted">
            <Receipt className="h-4 w-4" />
            <p className="text-[10px] font-semibold uppercase tracking-wider">Outstanding</p>
          </div>
          <p className="mt-2 font-serif text-2xl text-charcoal">{formatInr(outstanding)}</p>
        </div>
      </div>

      <div className="print:hidden flex flex-wrap items-end gap-3 rounded-2xl border border-charcoal/10 bg-cream p-4">
        <div>
          <label className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
            From
          </label>
          <input
            type="date"
            value={fromIso}
            max={toIso}
            onChange={(e) => setFromIso(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-charcoal/15 bg-ivory px-3 py-2 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-forest/40"
          />
        </div>
        <div>
          <label className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
            To
          </label>
          <input
            type="date"
            value={toIso}
            min={fromIso}
            max={toIsoDate(new Date())}
            onChange={(e) => setToIso(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-charcoal/15 bg-ivory px-3 py-2 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-forest/40"
          />
        </div>
        <p className="text-[11px] text-charcoal-muted">
          Showing {entries.length} entr{entries.length === 1 ? 'y' : 'ies'} between {fromIso} and{' '}
          {toIso}.
        </p>
      </div>

      {/* Printable statement area (also visible on screen) */}
      <div id="receipt" className="rounded-3xl border border-charcoal/10 bg-ivory p-6 sm:p-8">
        <div className="border-b border-charcoal/10 pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-gold-deep">
                {settings?.business_name ?? 'Bajrang Bali Milk Suppliers'}
              </p>
              <h2 className="mt-1 font-serif text-2xl font-medium text-charcoal">
                Customer Account Statement
              </h2>
              <p className="mt-1 text-xs text-charcoal-muted">
                {settings?.store_address ?? 'Pune, Maharashtra, India'}
                {settings?.whatsapp_number ? ` · WhatsApp ${settings.whatsapp_number}` : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
                Period
              </p>
              <p className="mt-1 text-sm font-medium text-charcoal">
                {formatDateShort(fromIso)} — {formatDateShort(toIso)}
              </p>
              <p className="mt-2 text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
                Customer
              </p>
              <p className="mt-1 text-sm font-medium text-charcoal">
                {user?.user_metadata?.full_name ?? user?.email ?? 'Customer'}
              </p>
            </div>
          </div>
        </div>

        {chronological.length === 0 ? (
          <p className="py-10 text-center text-sm text-charcoal-muted">
            No ledger entries in this period. Delivered subscriptions and orders appear here once
            they are billed.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-charcoal-subtle">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 pr-3 text-right">Qty</th>
                  <th className="py-2 pr-3 text-right">Rate</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 pr-3 text-center">Status</th>
                  <th className="py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                {chronological.map((entry) => {
                  running += entry.total_amount - entry.amount_paid;
                  const balance = running;
                  return (
                    <tr key={entry.id} className="border-t border-charcoal/8 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap text-charcoal">
                        {formatDateShort(entry.entry_date)}
                      </td>
                      <td className="py-2 pr-3 text-charcoal">
                        <p>{entry.description}</p>
                        <p className="text-[10px] uppercase tracking-wide text-charcoal-muted">
                          {entry.source === 'recurring' ? 'Subscription delivery' : entry.source === 'online_order' ? 'Online order' : 'Manual delivery'}
                          {entry.unit ? ` · ${entry.unit}` : ''}
                        </p>
                      </td>
                      <td className="py-2 pr-3 text-right text-charcoal">{entry.quantity}</td>
                      <td className="py-2 pr-3 text-right text-charcoal">
                        {entry.price_per_unit !== null ? formatInr(entry.price_per_unit) : '—'}
                      </td>
                      <td className="py-2 pr-3 text-right font-medium text-charcoal">
                        {formatInr(entry.total_amount)}
                      </td>
                      <td className="py-2 pr-3 text-right text-charcoal">
                        {formatInr(entry.amount_paid)}
                      </td>
                      <td className="py-2 pr-3 text-center">
                        <span
                          className={cn(
                            'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                            entry.payment_status === 'paid'
                              ? 'bg-forest/10 text-forest'
                              : 'bg-gold/20 text-gold-deep'
                          )}
                        >
                          {entry.payment_status}
                        </span>
                      </td>
                      <td className="py-2 text-right font-medium text-charcoal">
                        {formatInr(balance)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-charcoal/15">
                  <td colSpan={4} className="py-3 pr-3 text-right text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
                    Totals
                  </td>
                  <td className="py-3 pr-3 text-right font-serif text-lg text-charcoal">
                    {formatInr(totalBilled)}
                  </td>
                  <td className="py-3 pr-3 text-right font-serif text-lg text-forest">
                    {formatInr(totalPaid)}
                  </td>
                  <td className="py-3 pr-3 text-center text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
                    Outstanding
                  </td>
                  <td className="py-3 text-right font-serif text-lg text-charcoal">
                    {formatInr(outstanding)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        <div className="mt-6 border-t border-charcoal/10 pt-4 text-[10px] leading-relaxed text-charcoal-muted">
          <p>
            This statement is generated from the live delivery & order ledger. Amounts include only
            delivered goods; cancelled orders are excluded. For discrepancies, contact us on
            WhatsApp within 7 days of the statement date. This document is computer-generated and
            does not require a signature.
          </p>
        </div>
      </div>
    </div>
  );
}
