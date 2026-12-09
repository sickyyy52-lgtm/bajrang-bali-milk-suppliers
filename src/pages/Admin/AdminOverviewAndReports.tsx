import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  IndianRupee,
  Package,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { fetchStoreProducts } from '@/services/catalogService';
import { fetchAllCustomersAdmin, fetchAllOrdersAdmin } from '@/services/orderService';
import {
  fetchDeliveryRecordsRange,
  fetchLedgerOutstandingAll,
} from '@/services/deliveryLedgerService';
import { downloadCsv } from '@/lib/csv';
import {
  formatDateShort,
  formatDateTime,
  formatInr,
  ORDER_STATUS_META,
} from '@/lib/formatters';
import { Button } from '@/components/common/Button';
import { Skeleton } from '@/components/common/LoadingStates';
import { cn } from '@/lib/utils';

/* 1. Admin Overview (/admin) */
export function AdminOverviewPage() {
  const { data: orders = [], isLoading: ordLoading } = useQuery({
    queryKey: ['admin-orders'],
    queryFn: fetchAllOrdersAdmin,
  });
  const { data: customers = [], isLoading: custLoading } = useQuery({
    queryKey: ['admin-customers'],
    queryFn: fetchAllCustomersAdmin,
  });
  const { data: products = [], isLoading: prodLoading } = useQuery({
    queryKey: ['products', { includeInactive: true }],
    queryFn: () => fetchStoreProducts(true),
  });

  const stats = useMemo(() => {
    const validOrders = orders.filter((o) => o.status !== 'cancelled');
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthPrefix = now.toISOString().slice(0, 7);

    const totalRevenue = validOrders.reduce((s, o) => s + o.total_inr, 0);
    const todayRevenue = validOrders
      .filter((o) => o.placed_at.slice(0, 10) === todayStr)
      .reduce((s, o) => s + o.total_inr, 0);
    const monthlyRevenue = validOrders
      .filter((o) => o.placed_at.slice(0, 7) === monthPrefix)
      .reduce((s, o) => s + o.total_inr, 0);

    const pendingCount = orders.filter((o) => o.status === 'pending').length;
    const processingCount = orders.filter((o) =>
      ['confirmed', 'processing', 'ready_for_pickup', 'out_for_delivery'].includes(o.status)
    ).length;
    const deliveredCount = orders.filter((o) => o.status === 'delivered').length;

    const lowStockVariants = products.flatMap((p) =>
      p.variants
        .filter((v) => v.is_active && (v.physical_stock_quantity ?? v.stock_quantity) <= v.low_stock_threshold)
        .map((v) => ({
          productName: p.name,
          variantLabel: v.label,
          stock: (v.physical_stock_quantity ?? v.stock_quantity),
          threshold: v.low_stock_threshold,
        }))
    );

    // Daily revenue chart data (last 14 days from real orders)
    const dayMap = new Map<string, { date: string; revenue: number; orders: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      dayMap.set(key, { date: key.slice(5), revenue: 0, orders: 0 });
    }
    for (const o of validOrders) {
      const key = o.placed_at.slice(0, 10);
      const bucket = dayMap.get(key);
      if (bucket) {
        bucket.revenue = Number((bucket.revenue + o.total_inr).toFixed(2));
        bucket.orders += 1;
      }
    }

    // Best-selling products from real order_items
    const bestMap = new Map<string, { name: string; units: number; revenue: number }>();
    for (const o of validOrders) {
      for (const item of o.items) {
        const cur = bestMap.get(item.product_name) ?? {
          name: item.product_name,
          units: 0,
          revenue: 0,
        };
        cur.units += item.quantity;
        cur.revenue += item.line_total_inr;
        bestMap.set(item.product_name, cur);
      }
    }

    const bestSellers = Array.from(bestMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    return {
      totalRevenue,
      todayRevenue,
      monthlyRevenue,
      totalOrders: orders.length,
      pendingCount,
      processingCount,
      deliveredCount,
      totalCustomers: customers.length,
      lowStockVariants,
      dailySeries: Array.from(dayMap.values()),
      bestSellers,
    };
  }, [orders, customers, products]);

  if (ordLoading || custLoading || prodLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-forest">
            Operations Overview
          </p>
          <h1 className="mt-1 font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Store Performance & Live Metrics
          </h1>
        </div>
        <div className="flex gap-2.5">
          <Button to="/admin/variants" variant="outline" size="sm">
            Manage Prices
          </Button>
          <Button to="/admin/orders" variant="primary" size="sm">
            Manage Orders
          </Button>
        </div>
      </div>

      {/* 9 KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        {[
          { label: 'Total Revenue', value: formatInr(stats.totalRevenue), icon: IndianRupee },
          { label: "Today's Revenue", value: formatInr(stats.todayRevenue), icon: IndianRupee },
          { label: 'Monthly Revenue', value: formatInr(stats.monthlyRevenue), icon: IndianRupee },
          { label: 'Total Orders', value: String(stats.totalOrders), icon: ShoppingBag },
          { label: 'Pending Orders', value: String(stats.pendingCount), icon: Clock },
          { label: 'Processing / Active', value: String(stats.processingCount), icon: Package },
          { label: 'Delivered Orders', value: String(stats.deliveredCount), icon: CheckCircle2 },
          { label: 'Total Customers', value: String(stats.totalCustomers), icon: Users },
          {
            label: 'Low-Stock Variants',
            value: String(stats.lowStockVariants.length),
            icon: AlertTriangle,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-3xl border border-charcoal/10 bg-cream p-5 shadow-2xs"
            >
              <div className="flex items-center justify-between text-charcoal-subtle">
                <span className="text-[11px] font-semibold uppercase tracking-wider">
                  {kpi.label}
                </span>
                <Icon className="h-4 w-4 text-forest" />
              </div>
              <p className="mt-3 font-serif text-2xl sm:text-3xl font-semibold text-charcoal">
                {kpi.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Revenue & Orders Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
          <h2 className="font-serif text-2xl font-medium text-charcoal mb-1">
            14-Day Revenue Trend
          </h2>
          <p className="text-xs text-charcoal-muted mb-5">
            Computed strictly from non-cancelled customer orders in Supabase
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(36,41,35,0.08)" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(val: number) => [formatInr(val), 'Revenue']} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#173D32"
                  fill="#8DA897"
                  fillOpacity={0.35}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
          <h2 className="font-serif text-2xl font-medium text-charcoal mb-1">
            14-Day Order Volume
          </h2>
          <p className="text-xs text-charcoal-muted mb-5">Daily order count</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.dailySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(36,41,35,0.08)" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="orders" fill="#173D32" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Best Sellers & Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
          <h2 className="font-serif text-2xl font-medium text-charcoal mb-4">
            Best-Selling Products
          </h2>
          {stats.bestSellers.length === 0 ? (
            <p className="text-xs text-charcoal-muted py-6">
              Product sales rankings populate automatically as orders are placed.
            </p>
          ) : (
            <div className="divide-y divide-charcoal/8 text-sm">
              {stats.bestSellers.map((b) => (
                <div key={b.name} className="py-3 flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-charcoal">{b.name}</p>
                    <p className="text-xs text-charcoal-muted">{b.units} unit(s) sold</p>
                  </div>
                  <span className="font-semibold text-forest">{formatInr(b.revenue)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl font-medium text-charcoal">Low-Stock Alerts</h2>
            <Link to="/admin/inventory" className="text-xs font-semibold text-forest hover:underline">
              Adjust Stock
            </Link>
          </div>
          {stats.lowStockVariants.length === 0 ? (
            <p className="text-xs text-emerald-800 py-6">
              All active variants are currently above their low-stock threshold.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-charcoal/8 text-xs sm:text-sm">
              {stats.lowStockVariants.map((item, i) => (
                <div key={i} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-charcoal">{item.productName}</span>{' '}
                    <span className="text-charcoal-muted">({item.variantLabel})</span>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                      item.stock === 0
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                    )}
                  >
                    {item.stock} in stock
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Orders & Customers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-3xl border border-charcoal/10 bg-cream p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl font-medium text-charcoal">Recent Orders</h2>
            <Link to="/admin/orders" className="text-xs font-semibold text-forest hover:underline">
              All Orders
            </Link>
          </div>
          {orders.length === 0 ? (
            <p className="text-xs text-charcoal-muted py-6">No orders recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
                  <tr>
                    <th className="py-2.5 pr-3">Order</th>
                    <th className="py-2.5 pr-3">Customer</th>
                    <th className="py-2.5 pr-3">Total</th>
                    <th className="py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-charcoal/8">
                  {orders.slice(0, 6).map((o) => (
                    <tr key={o.id}>
                      <td className="py-3 pr-3 font-mono font-semibold text-forest">
                        {o.order_number}
                      </td>
                      <td className="py-3 pr-3">{o.customer_name}</td>
                      <td className="py-3 pr-3 font-semibold">{formatInr(o.total_inr)}</td>
                      <td className="py-3">
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.5 text-[10px] font-semibold',
                            ORDER_STATUS_META[o.status].badgeClass
                          )}
                        >
                          {ORDER_STATUS_META[o.status].label}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-3xl border border-charcoal/10 bg-cream p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl font-medium text-charcoal">Recent Customers</h2>
            <Link
              to="/admin/customers"
              className="text-xs font-semibold text-forest hover:underline"
            >
              All Customers
            </Link>
          </div>
          {customers.length === 0 ? (
            <p className="text-xs text-charcoal-muted py-6">No registered customers yet.</p>
          ) : (
            <div className="divide-y divide-charcoal/8 text-xs">
              {customers.slice(0, 6).map((c) => (
                <div key={c.profile.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-charcoal truncate">
                      {c.profile.full_name || c.profile.email}
                    </p>
                    <p className="text-charcoal-muted truncate">{c.profile.phone || c.profile.email}</p>
                  </div>
                  <span className="font-semibold text-forest shrink-0">
                    {formatInr(c.totalSpentInr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* 8. Sales & Reports (/admin/reports) */
export type ReportTab =
  | 'sales'
  | 'products'
  | 'customers'
  | 'deliveries'
  | 'pending-payments'
  | 'inventory';

const REPORT_TABS: Array<{ id: ReportTab; label: string }> = [
  { id: 'sales', label: 'Sales' },
  { id: 'products', label: 'Product-wise' },
  { id: 'customers', label: 'Customer-wise' },
  { id: 'deliveries', label: 'Deliveries' },
  { id: 'pending-payments', label: 'Pending Payments' },
  { id: 'inventory', label: 'Inventory' },
];

function cutoffDate(days: number): Date {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return cutoff;
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function AdminReportsPage() {
  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['admin-orders'],
    queryFn: fetchAllOrdersAdmin,
  });

  const [daysRange, setDaysRange] = useState<number>(30);
  const [tab, setTab] = useState<ReportTab>('sales');

  const reportData = useMemo(() => {
    const cutoff = cutoffDate(daysRange);

    const inWindow = orders.filter((o) => new Date(o.placed_at) >= cutoff);
    const completed = inWindow.filter((o) => o.status !== 'cancelled');
    const cancelled = inWindow.filter((o) => o.status === 'cancelled');

    const grossRevenue = completed.reduce((s, o) => s + o.total_inr, 0);
    const deliveryRevenue = completed
      .filter((o) => o.fulfillment_method === 'home_delivery')
      .reduce((s, o) => s + o.total_inr, 0);
    const pickupRevenue = completed
      .filter((o) => o.fulfillment_method === 'shop_pickup')
      .reduce((s, o) => s + o.total_inr, 0);

    return {
      inWindow,
      completedCount: completed.length,
      cancelledCount: cancelled.length,
      grossRevenue,
      deliveryRevenue,
      pickupRevenue,
      avgOrderValue: completed.length > 0 ? grossRevenue / completed.length : 0,
    };
  }, [orders, daysRange]);

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Sales & Reports
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Live database reports with one-click CSV export. No sample or invented figures.
          </p>
        </div>

        <select
          value={daysRange}
          onChange={(e) => setDaysRange(Number(e.target.value))}
          className="h-10 rounded-xl border border-charcoal/15 bg-cream px-3 text-xs font-semibold text-charcoal"
          aria-label="Report date range"
        >
          <option value={7}>Last 7 Days</option>
          <option value={30}>Last 30 Days</option>
          <option value={90}>Last 90 Days</option>
          <option value={365}>Last 365 Days</option>
        </select>
      </div>

      {/* Report tabs */}
      <div className="flex flex-wrap gap-2 border-b border-charcoal/10 pb-3">
        {REPORT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded-xl px-4 py-2 text-[11px] font-semibold uppercase tracking-wider transition-colors cursor-pointer',
              tab === t.id ? 'bg-forest text-ivory' : 'text-charcoal-muted hover:text-charcoal'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'sales' && (
        <SalesReportTab reportData={reportData} daysRange={daysRange} />
      )}
      {tab === 'products' && <ProductWiseReportTab orders={reportData.inWindow} daysRange={daysRange} />}
      {tab === 'customers' && <CustomerWiseReportTab orders={reportData.inWindow} daysRange={daysRange} />}
      {tab === 'deliveries' && <DeliveryReportTab daysRange={daysRange} daysAgoIso={isoDaysAgo(daysRange)} />}
      {tab === 'pending-payments' && <PendingPaymentsReportTab orders={orders} />}
      {tab === 'inventory' && <InventoryReportTab />}
    </div>
  );
}

/* ============================================================================
 * SALES REPORT (existing verified view, CSV via shared helper)
 * ============================================================================ */
interface SalesReportShape {
  inWindow: Awaited<ReturnType<typeof fetchAllOrdersAdmin>>;
  completedCount: number;
  cancelledCount: number;
  grossRevenue: number;
  deliveryRevenue: number;
  pickupRevenue: number;
  avgOrderValue: number;
}

function SalesReportTab({
  reportData,
  daysRange,
}: {
  reportData: SalesReportShape;
  daysRange: number;
}) {
  const exportCsv = () => {
    downloadCsv(
      `bbms-sales-report-${daysRange}d.csv`,
      [
        'Order Number',
        'Placed At',
        'Customer',
        'Phone',
        'Fulfillment',
        'Status',
        'Payment Method',
        'Payment Status',
        'Subtotal INR',
        'Tax INR',
        'Delivery Charge INR',
        'Total INR',
      ],
      reportData.inWindow.map((o) => [
        o.order_number,
        formatDateTime(o.placed_at),
        o.customer_name,
        o.customer_phone,
        o.fulfillment_method,
        o.status,
        o.payment_method,
        o.payment_status,
        o.subtotal_inr,
        o.tax_inr,
        o.delivery_charge_inr,
        o.total_inr,
      ])
    );
  };

  return (
    <>
      <div className="flex justify-end">
        <Button
          variant="outline"
          size="sm"
          onClick={exportCsv}
          disabled={reportData.inWindow.length === 0}
          leftIcon={<Download className="h-3.5 w-3.5" />}
        >
          Export CSV
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-charcoal-subtle">
            Net Sales ({daysRange}d)
          </span>
          <p className="mt-2 font-serif text-3xl font-semibold text-forest">
            {formatInr(reportData.grossRevenue)}
          </p>
        </div>
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-charcoal-subtle">
            Average Order Value
          </span>
          <p className="mt-2 font-serif text-3xl font-semibold text-charcoal">
            {formatInr(reportData.avgOrderValue)}
          </p>
        </div>
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-charcoal-subtle">
            Delivery Revenue
          </span>
          <p className="mt-2 font-serif text-3xl font-semibold text-charcoal">
            {formatInr(reportData.deliveryRevenue)}
          </p>
        </div>
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-charcoal-subtle">
            Shop Pickup Revenue
          </span>
          <p className="mt-2 font-serif text-3xl font-semibold text-charcoal">
            {formatInr(reportData.pickupRevenue)}
          </p>
        </div>
      </div>

      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
        <h2 className="font-serif text-2xl font-medium text-charcoal mb-4">
          Orders in Selected Window ({reportData.inWindow.length})
        </h2>
        {reportData.inWindow.length === 0 ? (
          <p className="text-xs text-charcoal-muted py-6">
            No orders recorded within the last {daysRange} days.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
                <tr>
                  <th className="py-2.5 pr-3">Order #</th>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Customer</th>
                  <th className="py-2.5 pr-3">Fulfillment</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {reportData.inWindow.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 pr-3 font-mono font-semibold text-forest">
                      {o.order_number}
                    </td>
                    <td className="py-3 pr-3">{formatDateShort(o.placed_at)}</td>
                    <td className="py-3 pr-3">{o.customer_name}</td>
                    <td className="py-3 pr-3">{o.fulfillment_method}</td>
                    <td className="py-3 pr-3">{ORDER_STATUS_META[o.status].label}</td>
                    <td className="py-3 text-right font-semibold">{formatInr(o.total_inr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* ============================================================================
 * PRODUCT-WISE SALES REPORT
 * ============================================================================ */
function ProductWiseReportTab({
  orders,
  daysRange,
}: {
  orders: Awaited<ReturnType<typeof fetchAllOrdersAdmin>>;
  daysRange: number;
}) {
  const rows = useMemo(() => {
    const map = new Map<string, { name: string; units: number; revenue: number; orders: Set<string> }>();
    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      for (const item of order.items) {
        const key = item.product_name;
        const row = map.get(key) ?? { name: key, units: 0, revenue: 0, orders: new Set<string>() };
        row.units += item.quantity;
        row.revenue += item.line_total_inr;
        row.orders.add(order.id);
        map.set(key, row);
      }
    }
    return [...map.values()]
      .map((r) => ({ ...r, orderCount: r.orders.size }))
      .sort((a, b) => b.revenue - a.revenue);
  }, [orders]);

  const exportCsv = () => {
    downloadCsv(
      `bbms-product-wise-sales-${daysRange}d.csv`,
      ['Product', 'Units Sold', 'Orders Containing', 'Revenue INR'],
      rows.map((r) => [r.name, r.units, r.orderCount, r.revenue])
    );
  };

  return (
    <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="font-serif text-2xl font-medium text-charcoal">Product-wise Sales ({daysRange}d)</h2>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0} leftIcon={<Download className="h-3.5 w-3.5" />}>
          Export CSV
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-charcoal-muted py-6">No product sales in this window.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
              <tr>
                <th className="py-2.5 pr-3">Product</th>
                <th className="py-2.5 pr-3 text-right">Units</th>
                <th className="py-2.5 pr-3 text-right">Orders</th>
                <th className="py-2.5 text-right">Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="py-3 pr-3 font-medium">{r.name}</td>
                  <td className="py-3 pr-3 text-right">{r.units}</td>
                  <td className="py-3 pr-3 text-right">{r.orderCount}</td>
                  <td className="py-3 text-right font-semibold">{formatInr(r.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * CUSTOMER-WISE PURCHASES REPORT
 * ============================================================================ */
function CustomerWiseReportTab({
  orders,
  daysRange,
}: {
  orders: Awaited<ReturnType<typeof fetchAllOrdersAdmin>>;
  daysRange: number;
}) {
  const rows = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; orders: number; spend: number }>();
    for (const order of orders) {
      if (order.status === 'cancelled') continue;
      const key = order.user_id ?? order.customer_phone;
      const row = map.get(key) ?? {
        name: order.customer_name,
        phone: order.customer_phone,
        orders: 0,
        spend: 0,
      };
      row.orders += 1;
      row.spend += order.total_inr;
      map.set(key, row);
    }
    return [...map.values()].sort((a, b) => b.spend - a.spend);
  }, [orders]);

  const exportCsv = () => {
    downloadCsv(
      `bbms-customer-wise-purchases-${daysRange}d.csv`,
      ['Customer', 'Phone', 'Orders', 'Spend INR'],
      rows.map((r) => [r.name, r.phone, r.orders, r.spend])
    );
  };

  return (
    <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="font-serif text-2xl font-medium text-charcoal">Customer-wise Purchases ({daysRange}d)</h2>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0} leftIcon={<Download className="h-3.5 w-3.5" />}>
          Export CSV
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="text-xs text-charcoal-muted py-6">No customer purchases in this window.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
              <tr>
                <th className="py-2.5 pr-3">Customer</th>
                <th className="py-2.5 pr-3">Phone</th>
                <th className="py-2.5 pr-3 text-right">Orders</th>
                <th className="py-2.5 text-right">Spend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {rows.map((r, i) => (
                <tr key={`${r.phone}-${i}`}>
                  <td className="py-3 pr-3 font-medium">{r.name}</td>
                  <td className="py-3 pr-3">{r.phone}</td>
                  <td className="py-3 pr-3 text-right">{r.orders}</td>
                  <td className="py-3 text-right font-semibold">{formatInr(r.spend)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * DELIVERY REPORT (from delivery_records — real scheduled vs actual records)
 * ============================================================================ */
function DeliveryReportTab({ daysRange, daysAgoIso }: { daysRange: number; daysAgoIso: string }) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const { data: records = [], isLoading } = useQuery({
    queryKey: ['admin-delivery-report', daysAgoIso, todayIso],
    queryFn: () => fetchDeliveryRecordsRange(daysAgoIso, todayIso),
  });

  const stats = useMemo(() => {
    const by = (s: string) => records.filter((r) => r.status === s).length;
    const delivered = by('delivered');
    const completed = delivered + by('failed') + by('skipped') + by('cancelled');
    return {
      total: records.length,
      scheduled: by('scheduled') + by('prepared') + by('out_for_delivery'),
      delivered,
      failed: by('failed'),
      completionRate: completed > 0 ? Math.round((delivered / completed) * 100) : 0,
    };
  }, [records]);

  const exportCsv = () => {
    downloadCsv(
      `bbms-delivery-report-${daysRange}d.csv`,
      [
        'Date',
        'Type',
        'Customer',
        'Phone',
        'Order Number',
        'Slot',
        'Status',
        'Planned Qty',
        'Actual Qty',
        'Driver',
        'Delivered At',
        'Notes',
      ],
      records.map((r) => [
        r.scheduled_for,
        r.order_number ? 'order' : 'recurring',
        r.customer_name,
        r.customer_phone,
        r.order_number ?? '',
        r.slot ?? '',
        r.status,
        r.quantity ?? '',
        r.actual_quantity ?? '',
        r.driver_name ?? '',
        r.delivered_at ? formatDateTime(r.delivered_at) : '',
        r.delivery_notes ?? '',
      ])
    );
  };

  if (isLoading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Stops', value: String(stats.total) },
          { label: 'Open / In Progress', value: String(stats.scheduled) },
          { label: 'Delivered', value: String(stats.delivered) },
          { label: 'Completion Rate', value: `${stats.completionRate}%` },
        ].map((card) => (
          <div key={card.label} className="rounded-3xl border border-charcoal/10 bg-cream p-4">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">{card.label}</span>
            <p className="mt-1.5 font-serif text-2xl font-semibold text-charcoal">{card.value}</p>
          </div>
        ))}
      </div>

      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-serif text-2xl font-medium text-charcoal">Deliveries ({daysRange}d)</h2>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={records.length === 0} leftIcon={<Download className="h-3.5 w-3.5" />}>
            Export CSV
          </Button>
        </div>
        {records.length === 0 ? (
          <p className="text-xs text-charcoal-muted py-6">No delivery records in this window.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
                <tr>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Customer</th>
                  <th className="py-2.5 pr-3">Order</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3 text-right">Planned</th>
                  <th className="py-2.5 pr-3 text-right">Actual</th>
                  <th className="py-2.5 text-right">Driver</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {records.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 pr-3 whitespace-nowrap">{formatDateShort(r.scheduled_for)}</td>
                    <td className="py-3 pr-3">{r.customer_name}</td>
                    <td className="py-3 pr-3 font-mono">{r.order_number ?? 'Recurring'}</td>
                    <td className="py-3 pr-3">{r.status}</td>
                    <td className="py-3 pr-3 text-right">{r.quantity ?? '—'}</td>
                    <td className="py-3 pr-3 text-right">{r.actual_quantity ?? '—'}</td>
                    <td className="py-3 text-right">{r.driver_name ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * PENDING PAYMENTS REPORT (orders delivered with dues + ledger outstanding)
 * ============================================================================ */
function PendingPaymentsReportTab({
  orders,
}: {
  orders: Awaited<ReturnType<typeof fetchAllOrdersAdmin>>;
}) {
  const { data: outstandingLedger = [], isLoading } = useQuery({
    queryKey: ['admin-ledger-outstanding'],
    queryFn: fetchLedgerOutstandingAll,
  });

  const outstandingOrders = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'delivered' && o.payment_status !== 'paid' && o.payment_status !== 'refunded'
      ),
    [orders]
  );

  const orderDues = outstandingOrders.reduce((s, o) => s + o.total_inr, 0);
  const ledgerDues = outstandingLedger.reduce((s, e) => s + Math.max(0, e.total_amount - e.amount_paid), 0);

  const exportCsv = () => {
    const orderRows = outstandingOrders.map((o) => [
      formatDateShort(o.placed_at),
      `Order ${o.order_number}`,
      o.customer_name,
      o.customer_phone,
      o.fulfillment_method,
      o.payment_method,
      o.payment_status,
      o.total_inr,
      o.total_inr,
    ]);
    const ledgerRows = outstandingLedger.map((e) => [
      e.entry_date,
      `Ledger · ${e.description}`,
      e.customer_name,
      e.customer_phone,
      'ledger',
      'ledger',
      e.payment_status,
      e.total_amount,
      Math.max(0, e.total_amount - e.amount_paid),
    ]);
    downloadCsv(
      'bbms-pending-payments.csv',
      ['Date', 'Source', 'Customer', 'Phone', 'Channel', 'Payment', 'Status', 'Amount INR', 'Outstanding INR'],
      [...orderRows, ...ledgerRows]
    );
  };

  if (isLoading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">Delivered Orders Due</span>
          <p className="mt-1.5 font-serif text-2xl font-semibold text-rose-700">{formatInr(orderDues)}</p>
          <p className="text-[10px] text-charcoal-muted">{outstandingOrders.length} orders</p>
        </div>
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">Ledger Dues</span>
          <p className="mt-1.5 font-serif text-2xl font-semibold text-rose-700">{formatInr(ledgerDues)}</p>
          <p className="text-[10px] text-charcoal-muted">{outstandingLedger.length} entries</p>
        </div>
        <div className="rounded-3xl border border-charcoal/10 bg-cream p-5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">Total Outstanding</span>
          <p className="mt-1.5 font-serif text-2xl font-semibold text-forest">{formatInr(orderDues + ledgerDues)}</p>
          <div className="mt-2">
            <Button variant="outline" size="sm" onClick={exportCsv} leftIcon={<Download className="h-3.5 w-3.5" />}>
              Export CSV
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
        <h2 className="font-serif text-2xl font-medium text-charcoal mb-4">Outstanding Dues (all time)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
              <tr>
                <th className="py-2.5 pr-3">Date</th>
                <th className="py-2.5 pr-3">Source</th>
                <th className="py-2.5 pr-3">Customer</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {outstandingOrders.map((o) => (
                <tr key={o.id}>
                  <td className="py-3 pr-3 whitespace-nowrap">{formatDateShort(o.placed_at)}</td>
                  <td className="py-3 pr-3 font-mono">Order {o.order_number}</td>
                  <td className="py-3 pr-3">{o.customer_name}</td>
                  <td className="py-3 pr-3">{o.payment_status}</td>
                  <td className="py-3 text-right font-semibold">{formatInr(o.total_inr)}</td>
                </tr>
              ))}
              {outstandingLedger.map((e) => (
                <tr key={e.id}>
                  <td className="py-3 pr-3 whitespace-nowrap">{formatDateShort(e.entry_date)}</td>
                  <td className="py-3 pr-3">Ledger · {e.description}</td>
                  <td className="py-3 pr-3">{e.customer_name}</td>
                  <td className="py-3 pr-3">{e.payment_status}</td>
                  <td className="py-3 text-right font-semibold">
                    {formatInr(Math.max(0, e.total_amount - e.amount_paid))}
                  </td>
                </tr>
              ))}
              {outstandingOrders.length === 0 && outstandingLedger.length === 0 && (
                <tr><td colSpan={5} className="py-8 text-center text-charcoal-muted">No outstanding dues. Everything is collected.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * INVENTORY ON-HAND REPORT
 * ============================================================================ */
function InventoryReportTab() {
  const { data: products = [], isLoading } = useQuery({
    queryKey: ['products', true],
    queryFn: () => fetchStoreProducts(true),
  });

  const rows = useMemo(() => {
    const list: Array<{
      product: string;
      variant: string;
      sku: string;
      price: number | null;
      stock: number;
      threshold: number;
      status: 'out' | 'low' | 'healthy';
    }> = [];
    for (const product of products) {
      for (const variant of product.variants) {
        list.push({
          product: product.name,
          variant: variant.label,
          sku: variant.sku ?? '',
          price: variant.price_inr,
          stock: (variant.physical_stock_quantity ?? variant.stock_quantity),
          threshold: variant.low_stock_threshold,
          status: (variant.physical_stock_quantity ?? variant.stock_quantity) === 0 ? 'out' : (variant.physical_stock_quantity ?? variant.stock_quantity) <= variant.low_stock_threshold ? 'low' : 'healthy',
        });
      }
    }
    return list.sort((a, b) => a.stock - b.stock);
  }, [products]);

  const exportCsv = () => {
    downloadCsv(
      'bbms-inventory-report.csv',
      ['Product', 'Variant', 'SKU', 'Price INR', 'Stock', 'Low-Stock Threshold', 'Status'],
      rows.map((r) => [r.product, r.variant, r.sku, r.price ?? 'pending', r.stock, r.threshold, r.status])
    );
  };

  if (isLoading) return <Skeleton className="h-72 w-full" />;

  return (
    <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="font-serif text-2xl font-medium text-charcoal">Inventory On Hand</h2>
        <Button variant="outline" size="sm" onClick={exportCsv} disabled={rows.length === 0} leftIcon={<Download className="h-3.5 w-3.5" />}>
          Export CSV
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
            <tr>
              <th className="py-2.5 pr-3">Product</th>
              <th className="py-2.5 pr-3">Variant</th>
              <th className="py-2.5 pr-3">SKU</th>
              <th className="py-2.5 pr-3 text-right">Price</th>
              <th className="py-2.5 pr-3 text-right">Stock</th>
              <th className="py-2.5 pr-3 text-right">Threshold</th>
              <th className="py-2.5 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-charcoal/8">
            {rows.map((r) => (
              <tr key={`${r.sku}-${r.variant}`}>
                <td className="py-3 pr-3 font-medium">{r.product}</td>
                <td className="py-3 pr-3">{r.variant}</td>
                <td className="py-3 pr-3 font-mono">{r.sku}</td>
                <td className="py-3 pr-3 text-right">{r.price !== null ? formatInr(r.price) : 'Pending'}</td>
                <td className="py-3 pr-3 text-right">{r.stock}</td>
                <td className="py-3 pr-3 text-right">{r.threshold}</td>
                <td className="py-3 text-right">
                  <span className={cn(
                    'rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase',
                    r.status === 'out' && 'bg-rose-100 text-rose-800 border-rose-200',
                    r.status === 'low' && 'bg-amber-100 text-amber-900 border-amber-300/70',
                    r.status === 'healthy' && 'bg-emerald-100 text-emerald-900 border-emerald-300/70'
                  )}>
                    {r.status === 'out' ? 'Out' : r.status === 'low' ? 'Low' : 'OK'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
