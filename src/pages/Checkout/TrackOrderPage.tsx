import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, PackageSearch, Search } from 'lucide-react';
import { toast } from 'sonner';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/forms/Input';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { trackOrderPublic } from '@/services/orderService';
import {
  formatDateTime,
  formatFulfillmentMethod,
  formatInr,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
} from '@/lib/formatters';
import type { OrderRecord } from '@/types/database';
import { cn } from '@/lib/utils';

export function TrackOrderPage() {
  const [searchParams] = useSearchParams();
  const [orderNumber, setOrderNumber] = useState(searchParams.get('order') ?? '');
  const [phone, setPhone] = useState(searchParams.get('phone') ?? '');
  const [isSearching, setIsSearching] = useState(false);
  const [trackedOrder, setTrackedOrder] = useState<OrderRecord | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const runLookup = async (ord: string, ph: string) => {
    if (!ord.trim() || !ph.trim()) {
      toast.error('Please enter both your Order Number and 10-digit Phone Number.');
      return;
    }
    setIsSearching(true);
    try {
      const res = await trackOrderPublic(ord.trim(), ph.trim());
      setTrackedOrder(res);
      setHasSearched(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to look up order.');
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    const initialOrder = searchParams.get('order');
    const initialPhone = searchParams.get('phone');
    if (initialOrder && initialPhone) {
      void runLookup(initialOrder, initialPhone);
    }
  }, [searchParams]);

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="lg" className="pt-12">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
              Real-Time Fulfillment Status
            </p>
            <h1 className="mt-2 font-serif text-4xl sm:text-5xl font-medium text-charcoal">
              Track Your Dairy Order
            </h1>
            <p className="mt-3 text-sm text-charcoal-muted max-w-lg mx-auto">
              Enter your order number (e.g., <code className="font-mono">BBMS-20261129-XXXXX</code>)
              and the mobile number used during checkout.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runLookup(orderNumber, phone);
            }}
            className="mt-8 rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 shadow-2xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Order Number"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
              />
              <Input
                label="10-Digit Mobile Number"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div className="mt-5 flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="md"
                isLoading={isSearching}
                leftIcon={<Search className="h-4 w-4" />}
              >
                Track Order
              </Button>
            </div>
          </form>

          {hasSearched && !trackedOrder && !isSearching && (
            <div className="mt-6 rounded-3xl border border-charcoal/10 bg-cream p-8 text-center">
              <PackageSearch className="mx-auto h-9 w-9 text-charcoal-subtle" />
              <p className="mt-3 font-serif text-2xl text-charcoal">No Matching Order Found</p>
              <p className="mt-1 text-xs text-charcoal-muted">
                Verify your order number and phone number, or sign in to view all orders in your
                customer dashboard.
              </p>
            </div>
          )}

          {trackedOrder && (
            <div className="mt-8 rounded-3xl border border-charcoal/12 bg-cream p-6 sm:p-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-charcoal/10 pb-5">
                <div>
                  <p className="font-mono text-sm font-bold text-forest">
                    {trackedOrder.order_number}
                  </p>
                  <p className="text-xs text-charcoal-muted">
                    Placed on {formatDateTime(trackedOrder.placed_at)} ·{' '}
                    {formatFulfillmentMethod(trackedOrder.fulfillment_method)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold',
                      ORDER_STATUS_META[trackedOrder.status].badgeClass
                    )}
                  >
                    {ORDER_STATUS_META[trackedOrder.status].label}
                  </span>
                  <span
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-semibold',
                      PAYMENT_STATUS_META[trackedOrder.payment_status].badgeClass
                    )}
                  >
                    Payment: {PAYMENT_STATUS_META[trackedOrder.payment_status].label}
                  </span>
                </div>
              </div>

              {trackedOrder.cancellation_reason && (
                <div className="rounded-2xl bg-rose-50 p-4 text-xs text-rose-800">
                  <strong>Cancellation Reason:</strong> {trackedOrder.cancellation_reason}
                </div>
              )}

              {/* Status Timeline */}
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-charcoal-subtle mb-4">
                  Order Status Timeline
                </h2>
                <ol className="relative border-l border-forest/25 ml-3 space-y-5">
                  {trackedOrder.history.map((entry, idx) => {
                    const isLatest = idx === trackedOrder.history.length - 1;
                    return (
                      <li key={entry.id} className="ml-6">
                        <span
                          className={cn(
                            'absolute -left-2.5 flex h-5 w-5 items-center justify-center rounded-full',
                            isLatest ? 'bg-forest text-ivory' : 'bg-sage-light text-forest'
                          )}
                        >
                          {isLatest ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                        </span>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-charcoal">
                            {ORDER_STATUS_META[entry.status]?.label ?? entry.status}
                          </p>
                          <span className="text-xs text-charcoal-subtle">
                            {formatDateTime(entry.created_at)}
                          </span>
                        </div>
                        {entry.note && (
                          <p className="mt-0.5 text-xs text-charcoal-muted">{entry.note}</p>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Items Summary */}
              <div className="border-t border-charcoal/10 pt-5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.2em] text-charcoal-subtle mb-3">
                  Items Ordered
                </h3>
                <div className="space-y-2 text-xs sm:text-sm">
                  {trackedOrder.items.map((item) => (
                    <div key={item.id} className="flex justify-between">
                      <span>
                        {item.product_name} ({item.variant_label}) × {item.quantity}
                      </span>
                      <span className="font-semibold">{formatInr(item.line_total_inr)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-charcoal/10 pt-2.5 font-semibold text-forest text-base">
                    <span>Total Amount</span>
                    <span>{formatInr(trackedOrder.total_inr)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </SectionContainer>
    </PageTransition>
  );
}
