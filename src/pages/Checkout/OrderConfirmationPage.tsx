import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, PackageSearch, Printer, ShoppingBag } from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { PageLoader } from '@/components/common/LoadingStates';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { useAuth } from '@/features/auth/AuthContext';
import { fetchOrderByNumber, trackOrderPublic } from '@/services/orderService';
import {
  formatDateShort,
  formatDateTime,
  formatFulfillmentMethod,
  formatInr,
  formatPaymentMethod,
  ORDER_STATUS_META,
  PAYMENT_STATUS_META,
} from '@/lib/formatters';
import { cn } from '@/lib/utils';

export function OrderConfirmationPage() {
  const { orderNumber = '' } = useParams<{ orderNumber: string }>();
  const [searchParams] = useSearchParams();
  const phoneParam = searchParams.get('phone') ?? '';
  const { isAuthenticated } = useAuth();

  const { data: order, isLoading } = useQuery({
    queryKey: ['order-confirmation', orderNumber, phoneParam],
    queryFn: async () => {
      if (isAuthenticated) {
        const direct = await fetchOrderByNumber(orderNumber);
        if (direct) return direct;
      }
      if (phoneParam) {
        return await trackOrderPublic(orderNumber, phoneParam);
      }
      return null;
    },
    enabled: Boolean(orderNumber),
  });

  if (isLoading) {
    return <PageLoader message="Loading order confirmation" />;
  }

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="lg" className="pt-12">
        <div id="receipt" className="mx-auto max-w-3xl rounded-[2rem] border border-charcoal/12 bg-cream p-7 sm:p-12 shadow-xs">
          <div className="text-center border-b border-charcoal/10 pb-8">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
              Order Confirmed
            </p>
            <h1 className="mt-2 font-serif text-3xl sm:text-5xl font-medium text-charcoal">
              Thank You for Your Order
            </h1>
            <p className="mt-3 text-sm text-charcoal-muted">
              Order Number:{' '}
              <strong className="font-mono text-base font-semibold text-forest">
                {orderNumber}
              </strong>
            </p>
          </div>

          {order && (
            <div className="mt-8 space-y-6">
              {/* Key Status Pills */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-ivory p-3.5">
                  <span className="block text-[10px] uppercase tracking-wider text-charcoal-subtle">
                    Order Status
                  </span>
                  <span
                    className={cn(
                      'mt-1 inline-block rounded-full border px-2.5 py-0.5 font-semibold',
                      ORDER_STATUS_META[order.status].badgeClass
                    )}
                  >
                    {ORDER_STATUS_META[order.status].label}
                  </span>
                </div>
                <div className="rounded-2xl bg-ivory p-3.5">
                  <span className="block text-[10px] uppercase tracking-wider text-charcoal-subtle">
                    Payment
                  </span>
                  <span
                    className={cn(
                      'mt-1 inline-block rounded-full border px-2.5 py-0.5 font-semibold',
                      PAYMENT_STATUS_META[order.payment_status].badgeClass
                    )}
                  >
                    {PAYMENT_STATUS_META[order.payment_status].label}
                  </span>
                </div>
                <div className="rounded-2xl bg-ivory p-3.5">
                  <span className="block text-[10px] uppercase tracking-wider text-charcoal-subtle">
                    Fulfillment
                  </span>
                  <span className="mt-1 block font-semibold text-charcoal">
                    {formatFulfillmentMethod(order.fulfillment_method)}
                  </span>
                </div>
                <div className="rounded-2xl bg-ivory p-3.5">
                  <span className="block text-[10px] uppercase tracking-wider text-charcoal-subtle">
                    Placed At
                  </span>
                  <span className="mt-1 block font-semibold text-charcoal">
                    {formatDateTime(order.placed_at)}
                  </span>
                </div>
              </div>

              {/* Items Table */}
              <div className="rounded-2xl border border-charcoal/10 overflow-hidden">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="bg-ivory text-[10px] uppercase tracking-wider text-charcoal-subtle">
                    <tr>
                      <th className="px-4 py-3">Product</th>
                      <th className="px-4 py-3 text-center">Qty</th>
                      <th className="px-4 py-3 text-right">Price</th>
                      <th className="px-4 py-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-charcoal/8">
                    {order.items.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-3">
                          <span className="font-semibold text-charcoal">{item.product_name}</span>
                          <span className="block text-xs text-charcoal-muted">
                            {item.variant_label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">{item.quantity}</td>
                        <td className="px-4 py-3 text-right">{formatInr(item.unit_price_inr)}</td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {formatInr(item.line_total_inr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="rounded-2xl bg-ivory p-5 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-charcoal-muted">Payment Method</span>
                  <span className="font-medium text-charcoal">
                    {formatPaymentMethod(order.payment_method)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-charcoal-muted">Subtotal</span>
                  <span className="font-medium text-charcoal">{formatInr(order.subtotal_inr)}</span>
                </div>
                {order.tax_inr > 0 && (
                  <div className="flex justify-between">
                    <span className="text-charcoal-muted">Tax</span>
                    <span className="font-medium text-charcoal">{formatInr(order.tax_inr)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-charcoal-muted">Delivery Charge</span>
                  <span className="font-medium text-charcoal">
                    {order.delivery_charge_inr === 0
                      ? 'Free'
                      : formatInr(order.delivery_charge_inr)}
                  </span>
                </div>
                {order.preferred_delivery_date && (
                  <div className="flex justify-between">
                    <span className="text-charcoal-muted">Delivery Date</span>
                    <span className="font-medium text-charcoal">
                      {formatDateShort(order.preferred_delivery_date)}
                      {order.delivery_slot ? ` · ${order.delivery_slot}` : ''}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-charcoal/10 pt-2.5 text-base font-semibold text-forest">
                  <span>Final Total</span>
                  <span>{formatInr(order.total_inr)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-8 pt-6 border-t border-charcoal/10 flex flex-wrap items-center justify-center gap-3">
            <Button
              to={`/track-order?order=${encodeURIComponent(orderNumber)}&phone=${encodeURIComponent(
                phoneParam
              )}`}
              variant="primary"
              size="md"
              leftIcon={<PackageSearch className="h-4 w-4" />}
            >
              Track Order Status
            </Button>

            {isAuthenticated && (
              <Link
                to="/account/orders"
                className="inline-flex h-12 items-center rounded-full border border-charcoal/20 px-6 text-xs font-semibold uppercase tracking-[0.14em] text-charcoal hover:border-forest hover:text-forest"
              >
                View in My Dashboard
              </Link>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-12 items-center gap-2 rounded-full border border-charcoal/20 px-5 text-xs font-semibold uppercase tracking-[0.14em] text-charcoal hover:border-forest cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              <span>Print Receipt</span>
            </button>

            <Button
              to="/products"
              variant="ghost"
              size="md"
              leftIcon={<ShoppingBag className="h-4 w-4" />}
            >
              Continue Shopping
            </Button>
          </div>
        </div>
      </SectionContainer>
    </PageTransition>
  );
}
