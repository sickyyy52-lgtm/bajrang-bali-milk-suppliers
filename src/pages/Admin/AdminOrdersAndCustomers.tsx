import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  adminUpdateOrderStatus,
  fetchAllCustomersAdmin,
  fetchAllOrdersAdmin,
} from '@/services/orderService';
import { fetchLedgerOutstandingAll } from '@/services/deliveryLedgerService';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/forms/Input';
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
import type {
  CustomerSummaryRecord,
  OrderRecord,
  OrderStatus,
  PaymentStatus,
} from '@/types/database';
import { allowedNextStatuses } from '@/lib/orderTransitions';
import { cn } from '@/lib/utils';

const ALL_ORDER_STATUSES: OrderStatus[] = [
  'pending',
  'confirmed',
  'processing',
  'ready_for_pickup',
  'out_for_delivery',
  'delivered',
  'cancelled',
];

const ALL_PAYMENT_STATUSES: PaymentStatus[] = [
  'pending',
  'authorized',
  'paid',
  'failed',
  'refunded',
];

/* ============================================================================
 * 5. ADMIN ORDER MANAGEMENT (/admin/orders)
 * ============================================================================ */
export function AdminOrdersPage() {
  const queryClient = useQueryClient();
  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['admin-orders'],
    queryFn: fetchAllOrdersAdmin,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
  });

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<string>('all');
  const [selectedOrder, setSelectedOrder] = useState<OrderRecord | null>(null);

  const [nextStatus, setNextStatus] = useState<OrderStatus>('confirmed');
  const [nextPaymentStatus, setNextPaymentStatus] = useState<PaymentStatus>('pending');
  const [statusNote, setStatusNote] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (fulfillmentFilter !== 'all' && o.fulfillment_method !== fulfillmentFilter) return false;
      if (q) {
        const hit =
          o.order_number.toLowerCase().includes(q) ||
          o.customer_name.toLowerCase().includes(q) ||
          o.customer_phone.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [orders, search, statusFilter, fulfillmentFilter]);

  const openOrderModal = (order: OrderRecord) => {
    setSelectedOrder(order);
    setNextStatus(order.status);
    setNextPaymentStatus(order.payment_status);
    setStatusNote('');
  };

  const handleStatusUpdate = async () => {
    if (!selectedOrder) return;
    if (nextStatus === 'cancelled' && !statusNote.trim()) {
      toast.error('Please enter a cancellation reason.');
      return;
    }

    setIsUpdating(true);
    try {
      await adminUpdateOrderStatus({
        orderId: selectedOrder.id,
        newStatus: nextStatus,
        note: statusNote.trim() || undefined,
        paymentStatus: nextPaymentStatus,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success(`Order ${selectedOrder.order_number} updated to ${ORDER_STATUS_META[nextStatus].label}.`);
      setSelectedOrder(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update order.');
    } finally {
      setIsUpdating(false);
    }
  };

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
          Order Management
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Manage Pune home deliveries and shop pickup orders. Every status change logs a timestamped
          record, and cancellations automatically restore reserved stock.
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-charcoal/10 bg-cream p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-charcoal-subtle" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer, phone..."
            className="h-10 w-full rounded-xl border border-charcoal/15 bg-ivory pl-9 pr-3 text-xs text-charcoal outline-none focus:border-forest"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-xl border border-charcoal/15 bg-ivory px-3 text-xs text-charcoal"
        >
          <option value="all">All Order Statuses</option>
          {ALL_ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ORDER_STATUS_META[s].label}
            </option>
          ))}
        </select>

        <select
          value={fulfillmentFilter}
          onChange={(e) => setFulfillmentFilter(e.target.value)}
          className="h-10 rounded-xl border border-charcoal/15 bg-ivory px-3 text-xs text-charcoal"
        >
          <option value="all">All Fulfillment Modes</option>
          <option value="home_delivery">Home Delivery</option>
          <option value="shop_pickup">Shop Pickup</option>
        </select>
      </div>

      {/* Orders Table */}
      <div className="rounded-3xl border border-charcoal/10 bg-cream overflow-hidden">
        {filteredOrders.length === 0 ? (
          <p className="p-10 text-center text-xs text-charcoal-muted">
            No matching orders found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-ivory text-[10px] uppercase tracking-wider text-charcoal-subtle">
                <tr>
                  <th className="px-4 py-3.5">Order #</th>
                  <th className="px-4 py-3.5">Placed</th>
                  <th className="px-4 py-3.5">Customer</th>
                  <th className="px-4 py-3.5">Fulfillment</th>
                  <th className="px-4 py-3.5">Total</th>
                  <th className="px-4 py-3.5">Payment</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {filteredOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3.5 font-mono font-bold text-forest">
                      {o.order_number}
                    </td>
                    <td className="px-4 py-3.5 text-charcoal-muted">
                      {formatDateShort(o.placed_at)}
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-charcoal">{o.customer_name}</p>
                      <p className="text-xs text-charcoal-muted">{o.customer_phone}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      {formatFulfillmentMethod(o.fulfillment_method)}
                    </td>
                    <td className="px-4 py-3.5 font-semibold">{formatInr(o.total_inr)}</td>
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                          PAYMENT_STATUS_META[o.payment_status].badgeClass
                        )}
                      >
                        {PAYMENT_STATUS_META[o.payment_status].label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          'rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
                          ORDER_STATUS_META[o.status].badgeClass
                        )}
                      >
                        {ORDER_STATUS_META[o.status].label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button variant="outline" size="sm" onClick={() => openOrderModal(o)}>
                        Inspect / Update
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Order Detail & Status Update Drawer/Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-charcoal/55 p-4 overflow-y-auto">
          <div className="my-8 w-full max-w-2xl rounded-3xl bg-cream p-6 sm:p-8 shadow-2xl space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-charcoal/10 pb-4">
              <div>
                <p className="font-mono text-lg font-bold text-forest">
                  {selectedOrder.order_number}
                </p>
                <p className="text-xs text-charcoal-muted">
                  Placed {formatDateTime(selectedOrder.placed_at)} ·{' '}
                  {formatFulfillmentMethod(selectedOrder.fulfillment_method)}
                  {selectedOrder.preferred_delivery_date && (
                    <>
                      {' '}· Delivery {formatDateShort(selectedOrder.preferred_delivery_date)}
                      {selectedOrder.delivery_slot ? ` (${selectedOrder.delivery_slot})` : ''}
                    </>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="rounded-full p-1.5 hover:bg-ivory cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Customer & Address */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl bg-ivory p-4 space-y-1">
                <p className="font-semibold uppercase text-[10px] tracking-wider text-charcoal-subtle">
                  Customer
                </p>
                <p className="font-semibold text-sm text-charcoal">{selectedOrder.customer_name}</p>
                <p>{selectedOrder.customer_phone}</p>
                {selectedOrder.customer_email && <p>{selectedOrder.customer_email}</p>}
              </div>
              <div className="rounded-2xl bg-ivory p-4 space-y-1">
                <p className="font-semibold uppercase text-[10px] tracking-wider text-charcoal-subtle">
                  Fulfillment Details
                </p>
                {selectedOrder.delivery_address ? (
                  <p className="leading-relaxed">
                    {selectedOrder.delivery_address.address_line1}
                    {selectedOrder.delivery_address.landmark
                      ? ` (${selectedOrder.delivery_address.landmark})`
                      : ''}
                    , {selectedOrder.delivery_address.city} -{' '}
                    {selectedOrder.delivery_address.pincode}
                  </p>
                ) : (
                  <p>Shop Pickup at Pune Counter</p>
                )}
                {selectedOrder.preferred_delivery_date && (
                  <p className="pt-1 text-charcoal">
                    <strong>Deliver on:</strong> {formatDateShort(selectedOrder.preferred_delivery_date)}
                    {selectedOrder.delivery_slot ? ` · ${selectedOrder.delivery_slot}` : ''}
                  </p>
                )}
                {selectedOrder.order_notes && (
                  <p className="text-charcoal-muted pt-1">
                    <strong>Note:</strong> {selectedOrder.order_notes}
                  </p>
                )}
              </div>
            </div>

            {/* Items */}
            <div className="rounded-2xl border border-charcoal/10 overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-ivory uppercase text-charcoal-subtle">
                  <tr>
                    <th className="px-3 py-2.5">Item</th>
                    <th className="px-3 py-2.5 text-center">Qty</th>
                    <th className="px-3 py-2.5 text-right">Price</th>
                    <th className="px-3 py-2.5 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-charcoal/8">
                  {selectedOrder.items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-3 py-2.5 font-medium">
                        {it.product_name} ({it.variant_label})
                      </td>
                      <td className="px-3 py-2.5 text-center">{it.quantity}</td>
                      <td className="px-3 py-2.5 text-right">{formatInr(it.unit_price_inr)}</td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {formatInr(it.line_total_inr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border-t border-charcoal/10 pt-3 text-xs font-medium text-charcoal-muted space-y-1">
              <div className="flex justify-between"><span>Subtotal</span><span>{formatInr(selectedOrder.subtotal_inr)}</span></div>
              {selectedOrder.tax_inr > 0 && (
                <div className="flex justify-between"><span>Tax</span><span>{formatInr(selectedOrder.tax_inr)}</span></div>
              )}
              <div className="flex justify-between"><span>Delivery</span><span>{selectedOrder.delivery_charge_inr === 0 ? 'Free' : formatInr(selectedOrder.delivery_charge_inr)}</span></div>
              <div className="flex justify-between border-t border-charcoal/10 pt-1.5 text-sm font-semibold text-charcoal">
                <span>{formatPaymentMethod(selectedOrder.payment_method)}</span>
                <span className="text-forest text-base">Total: {formatInr(selectedOrder.total_inr)}</span>
              </div>
            </div>

            {/* Update Status Form */}
            <div className="rounded-2xl border border-forest/20 bg-ivory p-4 space-y-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-forest">
                Update Order & Payment Status
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">
                    Order Status
                  </label>
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as OrderStatus)}
                    className="h-10 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs font-semibold"
                  >
                    {Array.from(
                      new Set([
                        selectedOrder.status,
                        ...allowedNextStatuses(selectedOrder.status, selectedOrder.fulfillment_method),
                      ])
                    ).map((s) => (
                      <option key={s} value={s}>
                        {ORDER_STATUS_META[s].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">
                    Payment Status
                  </label>
                  <select
                    value={nextPaymentStatus}
                    onChange={(e) => setNextPaymentStatus(e.target.value as PaymentStatus)}
                    className="h-10 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs font-semibold"
                  >
                    {ALL_PAYMENT_STATUSES.map((ps) => (
                      <option key={ps} value={ps}>
                        {PAYMENT_STATUS_META[ps].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <Input
                label={
                  nextStatus === 'cancelled'
                    ? 'Cancellation Reason (Required — restores stock)'
                    : 'Status Note / Dispatch Update (Optional)'
                }
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
              />

              <div className="flex justify-end gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedOrder(null)}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={isUpdating}
                  onClick={() => void handleStatusUpdate()}
                >
                  Save Order Update
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 6. ADMIN CUSTOMER MANAGEMENT (/admin/customers)
 * ============================================================================ */
export function AdminCustomersPage() {
  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['admin-customers'],
    queryFn: fetchAllCustomersAdmin,
  });

  const { data: outstandingEntries = [] } = useQuery({
    queryKey: ['admin-ledger-outstanding'],
    queryFn: fetchLedgerOutstandingAll,
  });

  const outstandingByCustomer = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of outstandingEntries) {
      const due = Math.max(0, entry.total_amount - entry.amount_paid);
      map.set(entry.customer_id, (map.get(entry.customer_id) ?? 0) + due);
    }
    return map;
  }, [outstandingEntries]);

  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerSummaryRecord | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.profile.full_name.toLowerCase().includes(q) ||
        c.profile.email.toLowerCase().includes(q) ||
        c.profile.phone.toLowerCase().includes(q)
    );
  }, [customers, search]);

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Customer Management
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Inspect customer profiles, saved Pune addresses, total spend, and order frequency.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-charcoal-subtle" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, phone..."
            className="h-10 w-full rounded-xl border border-charcoal/15 bg-cream pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      <div className="rounded-3xl border border-charcoal/10 bg-cream overflow-hidden">
        {filtered.length === 0 ? (
          <p className="p-10 text-center text-xs text-charcoal-muted">
            No registered customer accounts found.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-ivory text-[10px] uppercase tracking-wider text-charcoal-subtle">
                <tr>
                  <th className="px-4 py-3.5">Customer</th>
                  <th className="px-4 py-3.5">Phone</th>
                  <th className="px-4 py-3.5">Orders</th>
                  <th className="px-4 py-3.5">Total Spending</th>
                  <th className="px-4 py-3.5">Outstanding Dues</th>
                  <th className="px-4 py-3.5">Last Order</th>
                  <th className="px-4 py-3.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {filtered.map((c) => (
                  <tr key={c.profile.id}>
                    <td className="px-4 py-3.5">
                      <p className="font-semibold text-charcoal">
                        {c.profile.full_name || 'Unnamed Customer'}
                      </p>
                      <p className="text-xs text-charcoal-muted">{c.profile.email}</p>
                    </td>
                    <td className="px-4 py-3.5">{c.profile.phone || '—'}</td>
                    <td className="px-4 py-3.5">{c.orderCount}</td>
                    <td className="px-4 py-3.5 font-semibold text-forest">
                      {formatInr(c.totalSpentInr)}
                    </td>
                    <td className="px-4 py-3.5">
                      {(outstandingByCustomer.get(c.profile.id) ?? 0) > 0 ? (
                        <span className="font-semibold text-red-700">
                          {formatInr(outstandingByCustomer.get(c.profile.id) ?? 0)}
                        </span>
                      ) : (
                        <span className="text-charcoal-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-charcoal-muted">
                      {c.lastOrderDate ? formatDateShort(c.lastOrderDate) : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedCustomer(c)}
                      >
                        View Profile
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedCustomer && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-charcoal/55 p-4">
          <div className="w-full max-w-2xl rounded-3xl bg-cream p-6 sm:p-8 space-y-6 max-h-[88vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-charcoal/10 pb-4">
              <div>
                <h2 className="font-serif text-2xl font-medium text-charcoal">
                  {selectedCustomer.profile.full_name || selectedCustomer.profile.email}
                </h2>
                <p className="text-xs text-charcoal-muted">
                  {selectedCustomer.profile.email} · {selectedCustomer.profile.phone || 'No phone'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomer(null)}
                className="rounded-full p-1.5 hover:bg-ivory cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-2xl bg-ivory p-3.5">
                <span className="block text-[10px] uppercase text-charcoal-subtle">Orders</span>
                <span className="font-serif text-2xl font-semibold">
                  {selectedCustomer.orderCount}
                </span>
              </div>
              <div className="rounded-2xl bg-ivory p-3.5">
                <span className="block text-[10px] uppercase text-charcoal-subtle">
                  Total Spend
                </span>
                <span className="font-serif text-2xl font-semibold text-forest">
                  {formatInr(selectedCustomer.totalSpentInr)}
                </span>
              </div>
              <div className="rounded-2xl bg-ivory p-3.5">
                <span className="block text-[10px] uppercase text-charcoal-subtle">Addresses</span>
                <span className="font-serif text-2xl font-semibold">
                  {selectedCustomer.addresses.length}
                </span>
              </div>
            </div>

            {selectedCustomer.addresses.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-charcoal-subtle mb-2">
                  Saved Addresses
                </h3>
                <div className="space-y-2 text-xs">
                  {selectedCustomer.addresses.map((a) => (
                    <div key={a.id} className="rounded-2xl bg-ivory p-3.5">
                      <strong>{a.label}:</strong> {a.address_line1}, {a.city} - {a.pincode} (
                      {a.phone})
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-charcoal-subtle mb-2">
                Order History
              </h3>
              {selectedCustomer.orders.length === 0 ? (
                <p className="text-xs text-charcoal-muted">No orders placed yet.</p>
              ) : (
                <div className="divide-y divide-charcoal/8 text-xs">
                  {selectedCustomer.orders.map((o) => (
                    <div key={o.id} className="py-2.5 flex items-center justify-between">
                      <div>
                        <span className="font-mono font-semibold text-forest">
                          {o.order_number}
                        </span>{' '}
                        · {formatDateShort(o.placed_at)}
                      </div>
                      <div className="flex items-center gap-3">
                        <span>{ORDER_STATUS_META[o.status].label}</span>
                        <span className="font-semibold">{formatInr(o.total_inr)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
