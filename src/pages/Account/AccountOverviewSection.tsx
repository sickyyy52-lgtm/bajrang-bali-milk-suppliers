import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  IndianRupee,
  Package,
  Printer,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthContext';
import { fetchCustomerOrders, fetchOrderByNumber } from '@/services/orderService';
import { Button } from '@/components/common/Button';
import { Skeleton } from '@/components/common/LoadingStates';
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

const ACTIVE_STATUSES = new Set([
  'pending',
  'confirmed',
  'processing',
  'ready_for_pickup',
  'out_for_delivery',
]);

export function AccountOverviewPage() {
  const { user } = useAuth();

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['customer-orders', user?.id],
    queryFn: () => fetchCustomerOrders(user!.id),
    enabled: Boolean(user?.id),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const nonCancelledOrders = orders.filter((o) => o.status !== 'cancelled');
  const totalSpent = nonCancelledOrders.reduce((sum, o) => sum + o.total_inr, 0);
  const activeOrders = orders.filter((o) => ACTIVE_STATUSES.has(o.status));
  const completedOrders = orders.filter((o) => o.status === 'delivered');
  const latestOrder = orders[0] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
          Dashboard Overview
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Real-time summary of your Pune dairy orders, spending, and active deliveries.
        </p>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <div className="flex items-center justify-between text-charcoal-subtle">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Total Spent</span>
            <IndianRupee className="h-4 w-4 text-forest" />
          </div>
          <p className="mt-3 font-serif text-3xl font-semibold text-forest">
            {formatInr(totalSpent)}
          </p>
        </div>

        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <div className="flex items-center justify-between text-charcoal-subtle">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Total Orders</span>
            <Package className="h-4 w-4 text-forest" />
          </div>
          <p className="mt-3 font-serif text-3xl font-semibold text-charcoal">{orders.length}</p>
        </div>

        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <div className="flex items-center justify-between text-charcoal-subtle">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Active</span>
            <Truck className="h-4 w-4 text-gold-deep" />
          </div>
          <p className="mt-3 font-serif text-3xl font-semibold text-charcoal">
            {activeOrders.length}
          </p>
        </div>

        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <div className="flex items-center justify-between text-charcoal-subtle">
            <span className="text-[11px] font-semibold uppercase tracking-wider">Completed</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <p className="mt-3 font-serif text-3xl font-semibold text-charcoal">
            {completedOrders.length}
          </p>
        </div>
      </div>

      {/* Latest Order Status Highlight */}
      {latestOrder ? (
        <div className="rounded-3xl border border-forest/20 bg-forest text-ivory p-6 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-light">
              Latest Order Status
            </span>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              <h2 className="font-mono text-lg font-bold text-ivory">
                {latestOrder.order_number}
              </h2>
              <span className="rounded-full bg-gold px-3 py-0.5 text-xs font-bold text-forest-deep">
                {ORDER_STATUS_META[latestOrder.status].label}
              </span>
            </div>
            <p className="mt-1 text-xs text-ivory/75">
              Placed on {formatDateTime(latestOrder.placed_at)} ·{' '}
              {formatFulfillmentMethod(latestOrder.fulfillment_method)} ·{' '}
              {formatInr(latestOrder.total_inr)}
            </p>
          </div>
          <Button
            to={`/account/orders/${encodeURIComponent(latestOrder.order_number)}`}
            variant="ivory"
            size="sm"
            rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
          >
            View Order Details
          </Button>
        </div>
      ) : (
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-8 text-center">
          <ShoppingBag className="mx-auto h-9 w-9 text-forest" />
          <h2 className="mt-3 font-serif text-2xl text-charcoal">No Purchases Yet</h2>
          <p className="mt-1 text-xs text-charcoal-muted max-w-md mx-auto">
            Your placed dairy orders, itemized receipts, and status timelines will appear here as
            soon as you complete your first purchase.
          </p>
          <div className="mt-5">
            <Button to="/products" variant="primary" size="sm">
              Browse Dairy Catalogue
            </Button>
          </div>
        </div>
      )}

      {/* Recent Purchases Table */}
      {orders.length > 0 && (
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl font-medium text-charcoal">Recent Purchases</h2>
            <Link
              to="/account/orders"
              className="text-xs font-semibold uppercase tracking-wider text-forest hover:underline"
            >
              View All Orders
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-charcoal/10 text-[10px] uppercase tracking-wider text-charcoal-subtle">
                <tr>
                  <th className="py-3 pr-4">Order #</th>
                  <th className="py-3 pr-4">Date</th>
                  <th className="py-3 pr-4">Items</th>
                  <th className="py-3 pr-4">Total</th>
                  <th className="py-3 pr-4">Status</th>
                  <th className="py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {orders.slice(0, 5).map((order) => (
                  <tr key={order.id}>
                    <td className="py-3.5 pr-4 font-mono font-semibold text-forest">
                      {order.order_number}
                    </td>
                    <td className="py-3.5 pr-4 text-charcoal-muted">
                      {formatDateShort(order.placed_at)}
                    </td>
                    <td className="py-3.5 pr-4 text-charcoal">
                      {order.items.reduce((s, i) => s + i.quantity, 0)} unit(s)
                    </td>
                    <td className="py-3.5 pr-4 font-semibold text-charcoal">
                      {formatInr(order.total_inr)}
                    </td>
                    <td className="py-3.5 pr-4">
                      <span
                        className={cn(
                          'inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                          ORDER_STATUS_META[order.status].badgeClass
                        )}
                      >
                        {ORDER_STATUS_META[order.status].label}
                      </span>
                    </td>
                    <td className="py-3.5 text-right">
                      <Link
                        to={`/account/orders/${encodeURIComponent(order.order_number)}`}
                        className="text-xs font-semibold text-forest hover:underline"
                      >
                        Details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* B. My Orders List (/account/orders) */
export function AccountOrdersListPage() {
  const { user } = useAuth();
  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['customer-orders', user?.id],
    queryFn: () => fetchCustomerOrders(user!.id),
    enabled: Boolean(user?.id),
  });

  if (isLoading) {
    return <Skeleton className="h-80 w-full" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">My Orders</h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Complete history of your online dairy orders, payment status, and fulfillment progress.
        </p>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-10 text-center">
          <Package className="mx-auto h-9 w-9 text-charcoal-subtle" />
          <p className="mt-3 font-serif text-2xl text-charcoal">No orders found</p>
          <div className="mt-5">
            <Button to="/products" variant="primary" size="sm">
              Place Your First Order
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const totalUnits = order.items.reduce((s, i) => s + i.quantity, 0);
            return (
              <div
                key={order.id}
                className="rounded-3xl border border-charcoal/10 bg-cream p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-charcoal/10 pb-4">
                  <div>
                    <Link
                      to={`/account/orders/${encodeURIComponent(order.order_number)}`}
                      className="font-mono text-base font-bold text-forest hover:underline"
                    >
                      {order.order_number}
                    </Link>
                    <p className="text-xs text-charcoal-muted">
                      {formatDateTime(order.placed_at)} ·{' '}
                      {formatFulfillmentMethod(order.fulfillment_method)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'rounded-full border px-3 py-0.5 text-xs font-semibold',
                        PAYMENT_STATUS_META[order.payment_status].badgeClass
                      )}
                    >
                      {formatPaymentMethod(order.payment_method)} ·{' '}
                      {PAYMENT_STATUS_META[order.payment_status].label}
                    </span>
                    <span
                      className={cn(
                        'rounded-full border px-3 py-0.5 text-xs font-semibold',
                        ORDER_STATUS_META[order.status].badgeClass
                      )}
                    >
                      {ORDER_STATUS_META[order.status].label}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm">
                  <div className="text-charcoal-muted">
                    <strong className="text-charcoal">{totalUnits} item(s):</strong>{' '}
                    {order.items.map((i) => `${i.product_name} (${i.variant_label})`).join(', ')}
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-serif text-2xl font-semibold text-forest">
                      {formatInr(order.total_inr)}
                    </span>
                    <Button
                      to={`/account/orders/${encodeURIComponent(order.order_number)}`}
                      variant="outline"
                      size="sm"
                    >
                      Order Details
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* C. Order Details & Invoice (/account/orders/:orderNumber) */
export function AccountOrderDetailPage() {
  const { orderNumber = '' } = useParams<{ orderNumber: string }>();

  const { data: order, isLoading } = useQuery({
    queryKey: ['customer-order-detail', orderNumber],
    queryFn: () => fetchOrderByNumber(orderNumber),
    enabled: Boolean(orderNumber),
  });

  if (isLoading) {
    return <Skeleton className="h-96 w-full" />;
  }

  if (!order) {
    return (
      <div className="rounded-3xl border border-charcoal/10 bg-cream p-10 text-center">
        <p className="font-serif text-2xl text-charcoal">Order Not Found</p>
        <div className="mt-5">
          <Button to="/account/orders" variant="outline" size="sm">
            Back to My Orders
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link
          to="/account/orders"
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-charcoal-muted hover:text-forest"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to My Orders</span>
        </Link>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-full border border-charcoal/20 bg-cream px-4 py-2 text-xs font-semibold uppercase tracking-wider text-charcoal hover:border-forest cursor-pointer"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>Print Invoice / Receipt</span>
        </button>
      </div>

      <div id="receipt" className="rounded-3xl border border-charcoal/12 bg-cream p-6 sm:p-8 space-y-7">
        {/* Top Receipt Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-charcoal/10 pb-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
              Bajrang Bali Milk Suppliers · Order Receipt
            </p>
            <h1 className="mt-1 font-mono text-2xl font-bold text-forest">{order.order_number}</h1>
            <p className="mt-1 text-xs text-charcoal-muted">
              Placed on {formatDateTime(order.placed_at)}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-semibold',
                ORDER_STATUS_META[order.status].badgeClass
              )}
            >
              {ORDER_STATUS_META[order.status].label}
            </span>
            <span
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-semibold',
                PAYMENT_STATUS_META[order.payment_status].badgeClass
              )}
            >
              Payment: {PAYMENT_STATUS_META[order.payment_status].label}
            </span>
          </div>
        </div>

        {/* Product Breakdown */}
        <div className="rounded-2xl border border-charcoal/10 overflow-hidden">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-ivory text-[10px] uppercase tracking-wider text-charcoal-subtle">
              <tr>
                <th className="px-4 py-3">Item & Variant</th>
                <th className="px-4 py-3 text-right">Unit Price</th>
                <th className="px-4 py-3 text-center">Qty</th>
                <th className="px-4 py-3 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {order.items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3.5">
                    <span className="font-semibold text-charcoal">{item.product_name}</span>
                    <span className="block text-xs text-charcoal-muted">{item.variant_label}</span>
                  </td>
                  <td className="px-4 py-3.5 text-right">{formatInr(item.unit_price_inr)}</td>
                  <td className="px-4 py-3.5 text-center">{item.quantity}</td>
                  <td className="px-4 py-3.5 text-right font-semibold">
                    {formatInr(item.line_total_inr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Address & Totals Split */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-ivory p-5 text-xs space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-charcoal-subtle">
              {order.fulfillment_method === 'home_delivery'
                ? 'Delivery Address'
                : 'Shop Pickup Details'}
            </p>
            <p className="font-semibold text-sm text-charcoal">{order.customer_name}</p>
            <p className="text-charcoal-muted">{order.customer_phone}</p>
            {order.delivery_address ? (
              <p className="text-charcoal leading-relaxed">
                {order.delivery_address.address_line1}
                {order.delivery_address.address_line2
                  ? `, ${order.delivery_address.address_line2}`
                  : ''}
                {order.delivery_address.landmark
                  ? ` (Landmark: ${order.delivery_address.landmark})`
                  : ''}
                <br />
                {order.delivery_address.city}, {order.delivery_address.state} -{' '}
                {order.delivery_address.pincode}
              </p>
            ) : (
              <p className="text-charcoal">
                Counter Pickup — Bajrang Bali Milk Suppliers, Pune, Maharashtra
              </p>
            )}
            {order.order_notes && (
              <p className="pt-2 border-t border-charcoal/10 text-charcoal-muted">
                <strong>Notes:</strong> {order.order_notes}
              </p>
            )}
          </div>

          <div className="rounded-2xl bg-ivory p-5 space-y-2.5 text-sm">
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
                {order.delivery_charge_inr === 0 ? 'Free' : formatInr(order.delivery_charge_inr)}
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
            <div className="flex justify-between border-t border-charcoal/12 pt-3 text-base font-semibold text-forest">
              <span>Final Amount</span>
              <span>{formatInr(order.total_inr)}</span>
            </div>
          </div>
        </div>

        {/* Order Timeline */}
        <div className="border-t border-charcoal/10 pt-6">
          <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-charcoal-subtle mb-4">
            Order Timeline
          </h2>
          <ol className="relative border-l border-forest/25 ml-3 space-y-5">
            {order.history.map((h, idx) => {
              const latest = idx === order.history.length - 1;
              return (
                <li key={h.id} className="ml-6">
                  <span
                    className={cn(
                      'absolute -left-2.5 flex h-5 w-5 items-center justify-center rounded-full',
                      latest ? 'bg-forest text-ivory' : 'bg-sage-light text-forest'
                    )}
                  >
                    {latest ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock className="h-3 w-3" />}
                  </span>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-charcoal">
                      {ORDER_STATUS_META[h.status]?.label ?? h.status}
                    </span>
                    <span className="text-xs text-charcoal-subtle">
                      {formatDateTime(h.created_at)}
                    </span>
                  </div>
                  {h.note && <p className="mt-0.5 text-xs text-charcoal-muted">{h.note}</p>}
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>
  );
}
