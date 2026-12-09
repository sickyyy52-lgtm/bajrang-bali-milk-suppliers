import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  PackageCheck,
  Pencil,
  Plus,
  Repeat,
  Route,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/common/Button';
import { Skeleton } from '@/components/common/LoadingStates';
import { useBusinessSettings, useStoreProducts } from '@/hooks/useCatalog';
import {
  adminGenerateDailyDeliveries,
  adminUpdateDeliveryStatus,
  deleteRecurringSchedule,
  fetchCustomerOptions,
  fetchDeliveryRecordsRange,
  fetchRecurringSchedules,
  setRecurringScheduleActive,
  upsertRecurringSchedule,
} from '@/services/deliveryLedgerService';
import { fetchCustomerAddresses } from '@/services/orderService';
import { formatDateShort, formatInr } from '@/lib/formatters';
import {
  addDaysIso,
  isoDayOfWeek,
  monthGrid,
  startOfWeekIso,
  todayIsoDate,
} from '@/lib/deliverySchedule';
import type {
  CustomerAddress,
  DeliveryRecordView,
  DeliveryStatus,
  RecurringDeliverySchedule,
} from '@/types/database';
import { cn } from '@/lib/utils';

const DELIVERY_STATUS_META: Record<DeliveryStatus, { label: string; badgeClass: string; dotClass: string }> = {
  scheduled: { label: 'Scheduled', badgeClass: 'bg-amber-100 text-amber-900 border-amber-300/70', dotClass: 'bg-amber-400' },
  prepared: { label: 'Prepared', badgeClass: 'bg-sky-100 text-sky-900 border-sky-300/70', dotClass: 'bg-sky-400' },
  out_for_delivery: { label: 'Out for Delivery', badgeClass: 'bg-purple-100 text-purple-900 border-purple-300/70', dotClass: 'bg-purple-400' },
  delivered: { label: 'Delivered', badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300/70', dotClass: 'bg-emerald-500' },
  failed: { label: 'Failed', badgeClass: 'bg-rose-100 text-rose-900 border-rose-300/70', dotClass: 'bg-rose-500' },
  cancelled: { label: 'Cancelled', badgeClass: 'bg-stone-200 text-stone-600 border-stone-300', dotClass: 'bg-stone-400' },
  skipped: { label: 'Skipped', badgeClass: 'bg-stone-100 text-stone-600 border-stone-200', dotClass: 'bg-stone-300' },
};

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

function monthLabel(monthIso: string): string {
  const [y, m] = monthIso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(new Date(y, (m ?? 1) - 1, 1));
}

function fullDateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(y, (m ?? 1) - 1, d ?? 1));
}

export function AdminDeliveriesPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'calendar' | 'recurring'>('calendar');
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIsoDate());
  const [statusFilter, setStatusFilter] = useState<'all' | DeliveryStatus>('all');
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeDelivery, setActiveDelivery] = useState<string | null>(null);
  const [driverName, setDriverName] = useState('');
  const [actualQty, setActualQty] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [isSavingDelivery, setIsSavingDelivery] = useState(false);

  const gridWeeks = useMemo(() => monthGrid(selectedDate.slice(0, 7)), [selectedDate]);
  const rangeFrom = gridWeeks[0][0];
  const rangeTo = gridWeeks[gridWeeks.length - 1][6];

  const { data: settings } = useBusinessSettings();
  const { data: deliveries = [], isLoading } = useQuery({
    queryKey: ['admin-deliveries', rangeFrom, rangeTo],
    queryFn: () => fetchDeliveryRecordsRange(rangeFrom, rangeTo),
  });

  const invalidateDeliveries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-deliveries'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-orders'] }),
    ]);
  };

  const selectedDayDeliveries = useMemo(() => {
    return deliveries
      .filter((d) => d.scheduled_for === selectedDate)
      .filter((d) => statusFilter === 'all' || d.status === statusFilter)
      .sort((a, b) => (a.slot ?? '').localeCompare(b.slot ?? ''));
  }, [deliveries, selectedDate, statusFilter]);

  const dayCounts = useMemo(() => {
    const map = new Map<string, DeliveryRecordView[]>();
    for (const d of deliveries) {
      const list = map.get(d.scheduled_for) ?? [];
      list.push(d);
      map.set(d.scheduled_for, list);
    }
    return map;
  }, [deliveries]);

  const selectedDayStats = useMemo(() => {
    const list = dayCounts.get(selectedDate) ?? [];
    return {
      total: list.length,
      scheduled: list.filter((d) => d.status === 'scheduled').length,
      prepared: list.filter((d) => d.status === 'prepared').length,
      out: list.filter((d) => d.status === 'out_for_delivery').length,
      delivered: list.filter((d) => d.status === 'delivered').length,
      failed: list.filter((d) => d.status === 'failed').length,
    };
  }, [dayCounts, selectedDate]);

  const handleGenerate = async () => {
    setIsGenerating(true);
    try {
      const result = await adminGenerateDailyDeliveries(selectedDate);
      await invalidateDeliveries();
      toast.success(
        result.created > 0
          ? `${result.created} recurring ${result.created === 1 ? 'delivery' : 'deliveries'} scheduled for ${formatDateShort(selectedDate)}.`
          : `No pending recurring deliveries to generate for ${formatDateShort(selectedDate)}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not generate deliveries.');
    } finally {
      setIsGenerating(false);
    }
  };

  const beginDeliveryUpdate = (record: DeliveryRecordView, action: DeliveryStatus) => {
    setActiveDelivery(record.id);
    setDeliveryNotes(record.delivery_notes ?? '');
    setActualQty(String(record.quantity ?? 1));
    if (!driverName && record.driver_name) setDriverName(record.driver_name);
    if (action === 'delivered') return; // wait for explicit confirm
    void (async () => {
      try {
        await adminUpdateDeliveryStatus({
          deliveryId: record.id,
          status: action,
          notes: deliveryNotes.trim() || undefined,
        });
        await invalidateDeliveries();
        toast.success(`Marked as ${DELIVERY_STATUS_META[action].label}.`);
        setActiveDelivery(null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Update failed.');
      }
    })();
  };

  const confirmDelivered = async (record: DeliveryRecordView) => {
    const qty = Number(actualQty);
    if (!record.order_id && (!Number.isFinite(qty) || qty <= 0)) {
      toast.error('Enter a valid delivered quantity.');
      return;
    }
    setIsSavingDelivery(true);
    try {
      await adminUpdateDeliveryStatus({
        deliveryId: record.id,
        status: 'delivered',
        driverName: driverName.trim() || undefined,
        actualQuantity: record.order_id ? undefined : qty,
        notes: deliveryNotes.trim() || undefined,
      });
      await invalidateDeliveries();
      toast.success('Delivery recorded. Customer ledger and inventory updated.');
      setActiveDelivery(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not record delivery.');
    } finally {
      setIsSavingDelivery(false);
    }
  };

  const navigateMonth = (delta: number) => {
    const [y, m] = selectedDate.split('-').map(Number);
    const date = new Date(y, (m ?? 1) - 1 + delta, 1);
    setSelectedDate(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`);
  };

  const weekDays = useMemo(() => {
    const start = startOfWeekIso(selectedDate);
    return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
  }, [selectedDate]);

  const weekDeliveries = useMemo(
    () =>
      deliveries
        .filter((d) => weekDays.includes(d.scheduled_for))
        .filter((d) => statusFilter === 'all' || d.status === statusFilter),
    [deliveries, weekDays, statusFilter]
  );

  const isToday = selectedDate === todayIsoDate();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Delivery Calendar
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Day, week and month routes. Scheduled deliveries are never marked delivered automatically —
            record the actual hand-over here.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-2xl border border-charcoal/15 bg-cream p-1">
            {(['month', 'week', 'day'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className={cn(
                  'rounded-xl px-4 py-2 text-[11px] font-semibold uppercase tracking-wider transition-colors cursor-pointer',
                  view === v ? 'bg-forest text-ivory' : 'text-charcoal-muted hover:text-charcoal'
                )}
              >
                {v}
              </button>
            ))}
          </div>
          <Button
            variant="gold"
            size="sm"
            isLoading={isGenerating}
            onClick={() => void handleGenerate()}
            leftIcon={<Repeat className="h-3.5 w-3.5" />}
          >
            Generate Recurring
          </Button>
        </div>
      </div>

      {/* Inner tabs */}
      <div className="flex items-center gap-2 border-b border-charcoal/10 pb-3">
        <button
          type="button"
          onClick={() => setTab('calendar')}
          className={cn(
            'flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer',
            tab === 'calendar' ? 'bg-forest/10 text-forest' : 'text-charcoal-muted hover:text-charcoal'
          )}
        >
          <CalendarDays className="h-4 w-4" /> Deliveries
        </button>
        <button
          type="button"
          onClick={() => setTab('recurring')}
          className={cn(
            'flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors cursor-pointer',
            tab === 'recurring' ? 'bg-forest/10 text-forest' : 'text-charcoal-muted hover:text-charcoal'
          )}
        >
          <Repeat className="h-4 w-4" /> Recurring Schedules
        </button>
      </div>

      {tab === 'recurring' ? (
        <RecurringSchedulesPanel />
      ) : (
        <>
          {/* Date navigator + day stats */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedDate(addDaysIso(selectedDate, view === 'month' ? -7 : -1))}
                className="rounded-xl border border-charcoal/15 bg-cream p-2 hover:border-forest cursor-pointer"
                aria-label="Previous"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayIsoDate())}
                className="rounded-xl border border-charcoal/15 bg-cream px-4 py-2 text-xs font-semibold hover:border-forest cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(addDaysIso(selectedDate, view === 'month' ? 7 : 1))}
                className="rounded-xl border border-charcoal/15 bg-cream p-2 hover:border-forest cursor-pointer"
                aria-label="Next"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <div className="ml-2">
                <p className="text-sm font-semibold text-charcoal">
                  {view === 'month' ? monthLabel(selectedDate.slice(0, 7)) : fullDateLabel(selectedDate)}
                </p>
                {!isToday && (
                  <p className="text-[10px] uppercase tracking-wider text-charcoal-subtle">
                    {formatDateShort(selectedDate)}
                  </p>
                )}
              </div>
              {view === 'month' && (
                <div className="ml-2 flex items-center gap-1">
                  <button type="button" onClick={() => navigateMonth(-1)} className="rounded-lg p-1.5 hover:bg-charcoal/5 cursor-pointer" aria-label="Previous month">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" onClick={() => navigateMonth(1)} className="rounded-lg p-1.5 hover:bg-charcoal/5 cursor-pointer" aria-label="Next month">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | DeliveryStatus)}
              className="h-10 rounded-xl border border-charcoal/15 bg-cream px-3 text-xs font-semibold text-charcoal"
              aria-label="Filter by delivery status"
            >
              <option value="all">All Statuses</option>
              {Object.entries(DELIVERY_STATUS_META).map(([key, meta]) => (
                <option key={key} value={key}>{meta.label}</option>
              ))}
            </select>
          </div>

          {/* Day stat chips */}
          <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
            <span className="rounded-full border border-charcoal/15 bg-cream px-3 py-1.5 text-charcoal">{selectedDayStats.total} total</span>
            <span className="rounded-full border border-amber-300/70 bg-amber-100 px-3 py-1.5 text-amber-900">{selectedDayStats.scheduled} scheduled</span>
            <span className="rounded-full border border-sky-300/70 bg-sky-100 px-3 py-1.5 text-sky-900">{selectedDayStats.prepared} prepared</span>
            <span className="rounded-full border border-purple-300/70 bg-purple-100 px-3 py-1.5 text-purple-900">{selectedDayStats.out} out</span>
            <span className="rounded-full border border-emerald-300/70 bg-emerald-100 px-3 py-1.5 text-emerald-900">{selectedDayStats.delivered} delivered</span>
            <span className="rounded-full border border-rose-300/70 bg-rose-100 px-3 py-1.5 text-rose-900">{selectedDayStats.failed} failed</span>
          </div>

          {/* Month grid */}
          {view === 'month' && (
            <div className="rounded-3xl border border-charcoal/10 bg-cream p-3 sm:p-4">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">
                {WEEKDAY_LABELS.map((label) => (
                  <div key={label} className="py-1.5">{label}</div>
                ))}
              </div>
              {isLoading ? (
                <Skeleton className="mt-2 h-72 w-full" />
              ) : (
                <div className="grid grid-cols-7 gap-1.5">
                  {gridWeeks.flat().map((day) => {
                    const inMonth = day.startsWith(selectedDate.slice(0, 7));
                    const list = dayCounts.get(day) ?? [];
                    const selected = day === selectedDate;
                    const dayIso = isoDayOfWeek(day);
                    const isOperating =
                      !settings ||
                      settings.operating_days_of_week.length === 0 ||
                      settings.operating_days_of_week.includes(dayIso);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => setSelectedDate(day)}
                        className={cn(
                          'min-h-[74px] sm:min-h-[92px] rounded-2xl border p-1.5 sm:p-2 text-left align-top transition-all cursor-pointer',
                          selected
                            ? 'border-forest bg-forest/8 ring-2 ring-forest/60'
                            : 'border-charcoal/8 bg-ivory hover:border-forest/40',
                          !inMonth && 'opacity-40'
                        )}
                      >
                        <div className="flex items-center justify-between">
                          <span className={cn(
                            'flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold',
                            day === todayIsoDate() ? 'bg-forest text-ivory' : 'text-charcoal'
                          )}>
                            {Number(day.slice(8, 10))}
                          </span>
                          {!isOperating && (
                            <span className="text-[8px] uppercase tracking-wide text-charcoal-subtle">Closed</span>
                          )}
                        </div>
                        {list.length > 0 && (
                          <div className="mt-1.5 space-y-1">
                            <div className="flex items-center gap-1">
                              {Array.from(new Set(list.map((d) => DELIVERY_STATUS_META[d.status].dotClass)))
                                .slice(0, 4)
                                .map((dot, i) => (
                                  <span key={i} className={cn('h-1.5 w-1.5 rounded-full', dot)} />
                                ))}
                            </div>
                            <span className="hidden sm:block text-[10px] font-semibold text-charcoal-muted">
                              {list.length} {list.length === 1 ? 'delivery' : 'deliveries'}
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Week view */}
          {view === 'week' && (
            <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
              {weekDays.map((day) => {
                const list = weekDeliveries.filter((d) => d.scheduled_for === day);
                return (
                  <div key={day} className="rounded-3xl border border-charcoal/10 bg-cream p-3">
                    <button
                      type="button"
                      onClick={() => { setSelectedDate(day); setView('day'); }}
                      className="w-full text-left cursor-pointer"
                    >
                      <p className="text-[10px] uppercase tracking-wider text-charcoal-subtle">
                        {new Intl.DateTimeFormat('en-IN', { weekday: 'short' }).format(new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))))}
                      </p>
                      <p className={cn('text-lg font-serif font-semibold', day === todayIsoDate() ? 'text-forest' : 'text-charcoal')}>
                        {Number(day.slice(8, 10))}
                      </p>
                    </button>
                    <div className="mt-2 space-y-2">
                      {list.length === 0 ? (
                        <p className="text-[10px] text-charcoal-subtle">No deliveries</p>
                      ) : (
                        list.map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => { setSelectedDate(day); setView('day'); }}
                            className="block w-full rounded-xl border border-charcoal/10 bg-ivory p-2 text-left hover:border-forest/40 cursor-pointer"
                          >
                            <span className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-semibold text-charcoal truncate">{d.customer_name}</span>
                              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DELIVERY_STATUS_META[d.status].dotClass)} />
                            </span>
                            <span className="mt-0.5 block text-[9px] text-charcoal-muted line-clamp-2">
                              {d.order_number ?? d.items_summary[0] ?? 'Delivery'}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Selected day route sheet */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-serif text-2xl font-medium text-charcoal">
                {view === 'week' ? 'Selected Day Route' : 'Route Sheet'} · {formatDateShort(selectedDate)}
              </h2>
              <span className="text-[11px] font-semibold text-charcoal-subtle">
                {selectedDayDeliveries.length} {selectedDayDeliveries.length === 1 ? 'stop' : 'stops'}
              </span>
            </div>

            {isLoading ? (
              <Skeleton className="h-48 w-full" />
            ) : selectedDayDeliveries.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-charcoal/20 bg-cream p-10 text-center">
                <Truck className="mx-auto h-8 w-8 text-charcoal-subtle" />
                <p className="mt-3 text-sm font-semibold text-charcoal">No deliveries scheduled for this date.</p>
                <p className="mt-1 text-xs text-charcoal-muted">
                  Orders with a delivery date appear automatically. For recurring milk customers, run
                  “Generate Recurring” or manage schedules in the Recurring tab.
                </p>
              </div>
            ) : (
              selectedDayDeliveries.map((record) => {
                const meta = DELIVERY_STATUS_META[record.status];
                const isFinal = ['delivered', 'failed', 'cancelled', 'skipped'].includes(record.status);
                const isActive = activeDelivery === record.id;
                // Order-linked records may only progress through the order lifecycle;
                // the server enforces it, so mirror it in the UI.
                const orderLinked = Boolean(record.order_id);
                const isPickupOrder = record.fulfillment_method === 'shop_pickup';
                const canMarkOut =
                  !orderLinked || (!isPickupOrder && record.order_status === 'processing');
                const canMarkDelivered =
                  !orderLinked ||
                  (!isPickupOrder && record.order_status === 'out_for_delivery') ||
                  (isPickupOrder && record.order_status === 'ready_for_pickup');
                return (
                  <div
                    key={record.id}
                    className="rounded-3xl border border-charcoal/10 bg-cream p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn('rounded-full border px-2.5 py-0.5 text-[10px] font-semibold', meta.badgeClass)}>
                            {meta.label}
                          </span>
                          {record.order_number ? (
                            <span className="font-mono text-xs font-bold text-forest">{record.order_number}</span>
                          ) : (
                            <span className="rounded-full bg-forest/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-forest">
                              Recurring
                            </span>
                          )}
                          {record.slot && (
                            <span className="text-[10px] font-semibold text-charcoal-muted">{record.slot}</span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm font-semibold text-charcoal">{record.customer_name}</p>
                        <p className="text-xs text-charcoal-muted">
                          <a href={`tel:${record.customer_phone}`} className="hover:text-forest">{record.customer_phone || 'No phone'}</a>
                        </p>
                        {record.address_text && (
                          <p className="mt-1 text-xs leading-relaxed text-charcoal-muted">{record.address_text}</p>
                        )}
                        {record.items_summary.length > 0 && (
                          <ul className="mt-2 list-inside list-disc text-xs text-charcoal">
                            {record.items_summary.map((line, i) => (
                              <li key={i}>{line}</li>
                            ))}
                          </ul>
                        )}
                        {record.total_inr !== null && (
                          <p className="mt-1.5 text-xs font-semibold text-forest">Order total: {formatInr(record.total_inr)}</p>
                        )}
                        {record.driver_name && (
                          <p className="mt-1 text-[10px] uppercase tracking-wide text-charcoal-subtle">Driver: {record.driver_name}</p>
                        )}
                        {record.delivery_notes && (
                          <p className="mt-1 text-xs text-charcoal-muted"><strong>Notes:</strong> {record.delivery_notes}</p>
                        )}
                      </div>

                      {!isFinal && (
                        <div className="flex flex-col items-stretch gap-2">
                          {record.status === 'scheduled' && (
                            <Button variant="outline" size="sm" onClick={() => beginDeliveryUpdate(record, 'prepared')} leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}>
                              Mark Prepared
                            </Button>
                          )}
                          {record.status !== 'out_for_delivery' && canMarkOut && (
                            <Button variant="outline" size="sm" onClick={() => beginDeliveryUpdate(record, 'out_for_delivery')} leftIcon={<Route className="h-3.5 w-3.5" />}>
                              Out for Delivery
                            </Button>
                          )}
                          {canMarkDelivered ? (
                            <Button variant="primary" size="sm" onClick={() => { setActiveDelivery(isActive ? null : record.id); setActualQty(String(record.quantity ?? 1)); }} leftIcon={<PackageCheck className="h-3.5 w-3.5" />}>
                              Mark Delivered
                            </Button>
                          ) : (
                            <p className="rounded-xl border border-charcoal/12 bg-ivory px-3 py-2 text-[10px] leading-snug text-charcoal-muted">
                              Managed from the order page — advance the order to{' '}
                              {isPickupOrder ? 'Ready for Pickup' : 'Out for Delivery'} in{' '}
                              <a href="/admin/orders" className="font-semibold text-forest underline">Admin → Orders</a>
                              {record.order_status ? ` (currently ${record.order_status.split('_').join(' ')})` : ''}.
                            </p>
                          )}
                          <div className="flex gap-2">
                            <button type="button" onClick={() => beginDeliveryUpdate(record, 'failed')} className="flex-1 rounded-xl border border-rose-200 px-2 py-1.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer">Failed</button>
                            <button type="button" onClick={() => beginDeliveryUpdate(record, 'skipped')} className="flex-1 rounded-xl border border-stone-200 px-2 py-1.5 text-[10px] font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer">Skip</button>
                            <button type="button" onClick={() => beginDeliveryUpdate(record, 'cancelled')} className="flex-1 rounded-xl border border-stone-200 px-2 py-1.5 text-[10px] font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer">Cancel</button>
                          </div>
                        </div>
                      )}
                      {isFinal && (
                        <div className="text-right text-[11px] text-charcoal-muted">
                          {record.status === 'delivered' && record.delivered_at && (
                            <p>Delivered {new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(record.delivered_at))}</p>
                          )}
                          {record.actual_quantity !== null && <p>Actual qty: {record.actual_quantity}</p>}
                        </div>
                      )}
                    </div>

                    {isActive && !isFinal && (
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-2xl border border-forest/20 bg-ivory p-4">
                        {!record.order_id && (
                          <div className="sm:col-span-1">
                            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Actual Qty</label>
                            <input type="number" min={0} step="0.25" value={actualQty} onChange={(e) => setActualQty(e.target.value)} className="h-10 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
                          </div>
                        )}
                        {record.order_id && (
                          <p className="sm:col-span-1 rounded-xl bg-cream px-3 py-2 text-[10px] text-charcoal-muted">Online order quantities are fixed from the confirmed order lines.</p>
                        )}
                        <div className="sm:col-span-1">
                          <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Driver Name</label>
                          <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="e.g. Ravi" className="h-10 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Delivery Notes</label>
                          <input type="text" value={deliveryNotes} onChange={(e) => setDeliveryNotes(e.target.value)} placeholder="Gate code, handed to family member…" className="h-10 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
                        </div>
                        <div className="sm:col-span-4 flex justify-end gap-2">
                          <Button variant="outline" size="sm" onClick={() => setActiveDelivery(null)}>Discard</Button>
                          <Button variant="primary" size="sm" isLoading={isSavingDelivery} onClick={() => void confirmDelivered(record)} leftIcon={<Check className="h-3.5 w-3.5" />}>
                            Confirm Delivery & Post Ledger
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ============================================================================
 * RECURRING SCHEDULES PANEL (daily milk subscriptions)
 * ============================================================================ */
function RecurringSchedulesPanel() {
  const queryClient = useQueryClient();
  const { data: settings } = useBusinessSettings();
  const { data: schedules = [], isLoading } = useQuery({
    queryKey: ['admin-recurring-schedules'],
    queryFn: fetchRecurringSchedules,
  });
  const { data: customerOptions = [], isLoading: customersLoading } = useQuery({
    queryKey: ['customer-options'],
    queryFn: fetchCustomerOptions,
  });
  const { data: products = [] } = useStoreProducts(true);

  const [editing, setEditing] = useState<RecurringDeliverySchedule | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [variantId, setVariantId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [frequency, setFrequency] = useState<'daily' | 'weekly'>('daily');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5, 6, 7]);
  const [slot, setSlot] = useState('');
  const [addressId, setAddressId] = useState('');
  const [instructions, setInstructions] = useState('');
  const [startDate, setStartDate] = useState(() => todayIsoDate());
  const [endDate, setEndDate] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const { data: customerAddresses = [] } = useQuery({
    queryKey: ['customer-addresses', customerId],
    queryFn: () => fetchCustomerAddresses(customerId),
    enabled: Boolean(customerId),
  });

  const variantGroups = useMemo(() => {
    return products
      .map((product) => ({
        product,
        variants: product.variants.filter((v) => v.is_active),
      }))
      .filter((group) => group.variants.length > 0);
  }, [products]);

  const openNewForm = () => {
    setEditing(null);
    setCustomerId('');
    setVariantId('');
    setQuantity('1');
    setFrequency('daily');
    setDaysOfWeek([1, 2, 3, 4, 5, 6, 7]);
    setSlot(settings?.delivery_slots?.[0] ?? '');
    setAddressId('');
    setInstructions('');
    setStartDate(todayIsoDate());
    setEndDate('');
    setShowForm(true);
  };

  const openEditForm = (schedule: RecurringDeliverySchedule) => {
    setEditing(schedule);
    setCustomerId(schedule.customer_id);
    setVariantId(schedule.variant_id);
    setQuantity(String(schedule.quantity));
    setFrequency(schedule.frequency);
    setDaysOfWeek(schedule.days_of_week ?? [1, 2, 3, 4, 5, 6, 7]);
    setSlot(schedule.slot ?? '');
    setAddressId(schedule.address_id ?? '');
    setInstructions(schedule.instructions ?? '');
    setStartDate(schedule.start_date);
    setEndDate(schedule.end_date ?? '');
    setShowForm(true);
  };

  const handleSave = async () => {
    const qty = Number(quantity);
    if (!customerId) return toast.error('Select a customer.');
    if (!variantId) return toast.error('Select the product & pack size.');
    if (!Number.isFinite(qty) || qty <= 0) return toast.error('Enter a valid quantity.');
    if (frequency === 'weekly' && daysOfWeek.length === 0)
      return toast.error('Select at least one delivery day for weekly schedules.');

    setIsSaving(true);
    try {
      await upsertRecurringSchedule({
        id: editing?.id,
        customer_id: customerId,
        variant_id: variantId,
        quantity: qty,
        frequency,
        days_of_week: frequency === 'weekly' ? daysOfWeek : null,
        slot: slot || null,
        address_id: addressId || null,
        instructions: instructions.trim() || null,
        start_date: startDate,
        end_date: endDate || null,
        is_active: true,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-recurring-schedules'] });
      setShowForm(false);
      toast.success(editing ? 'Schedule updated.' : 'Recurring schedule created.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save schedule.');
    } finally {
      setIsSaving(false);
    }
  };

  const toggleDay = (isodow: number) => {
    setDaysOfWeek((prev) =>
      prev.includes(isodow) ? prev.filter((d) => d !== isodow) : [...prev, isodow].sort()
    );
  };

  if (isLoading) return <Skeleton className="h-96 w-full" />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-charcoal-muted">
          Subscriptions generate scheduled stops on the calendar. Each stop is posted to the customer
          ledger only when actually marked delivered.
        </p>
        <Button variant="primary" size="sm" onClick={openNewForm} leftIcon={<Plus className="h-3.5 w-3.5" />}>
          Add Recurring Schedule
        </Button>
      </div>

      {showForm && (
        <div className="rounded-3xl border border-forest/25 bg-ivory p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-xl text-charcoal">
              {editing ? 'Edit Schedule' : 'New Recurring Schedule'}
            </h3>
            <button type="button" onClick={() => setShowForm(false)} className="rounded-full p-1.5 hover:bg-charcoal/5 cursor-pointer" aria-label="Close form">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Customer *</label>
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs">
                <option value="">{customersLoading ? 'Loading…' : 'Select customer'}</option>
                {customerOptions.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Product & Pack *</label>
              <select value={variantId} onChange={(e) => setVariantId(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs">
                <option value="">Select variant</option>
                {variantGroups.map((group) => (
                  <optgroup key={group.product.id} label={group.product.name}>
                    {group.variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>{variant.label}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Quantity per Delivery *</label>
              <input type="number" min={0.25} step="0.25" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Frequency</label>
              <select value={frequency} onChange={(e) => setFrequency(e.target.value as 'daily' | 'weekly')} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs">
                <option value="daily">Every day</option>
                <option value="weekly">Weekly (choose days)</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Delivery Slot</label>
              <select value={slot} onChange={(e) => setSlot(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs">
                <option value="">No fixed slot</option>
                {(settings?.delivery_slots ?? []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Saved Address</label>
              <select value={addressId} onChange={(e) => setAddressId(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" disabled={!customerId}>
                <option value="">{customerId ? 'No address linked' : 'Select customer first'}</option>
                {customerAddresses.map((addr: CustomerAddress) => (
                  <option key={addr.id} value={addr.id}>
                    {addr.label}: {addr.address_line1}, {addr.pincode}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Start Date</label>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">End Date (optional)</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Instructions</label>
              <input type="text" value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Leave at doorstep, morning only…" className="h-11 w-full rounded-xl border border-charcoal/20 bg-cream px-3 text-xs" />
            </div>
          </div>

          {frequency === 'weekly' && (
            <div className="flex flex-wrap gap-2">
              {ISO_WEEKDAYS.map((isodow, i) => (
                <button
                  key={isodow}
                  type="button"
                  onClick={() => toggleDay(isodow)}
                  className={cn(
                    'h-9 rounded-xl border px-3 text-xs font-semibold cursor-pointer',
                    daysOfWeek.includes(isodow)
                      ? 'border-forest bg-forest text-ivory'
                      : 'border-charcoal/15 text-charcoal-muted'
                  )}
                >
                  {WEEKDAY_LABELS[i]}
                </button>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowForm(false)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={isSaving} onClick={() => void handleSave()}>
              {editing ? 'Save Schedule' : 'Create Schedule'}
            </Button>
          </div>
        </div>
      )}

      {schedules.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-charcoal/20 bg-cream p-10 text-center text-xs text-charcoal-muted">
          No recurring schedules yet. Add your daily milk customers to build their automatic route.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-3xl border border-charcoal/10 bg-cream">
          <table className="w-full text-left text-xs">
            <thead className="bg-ivory uppercase text-[10px] text-charcoal-subtle">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3">Qty</th>
                <th className="px-4 py-3">Frequency</th>
                <th className="px-4 py-3">Slot</th>
                <th className="px-4 py-3">Active</th>
                <th className="px-4 py-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {schedules.map((s) => (
                <tr key={s.id} className={cn(!s.is_active && 'opacity-55')}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-charcoal">{s.customer_name}</p>
                    <p className="text-[10px] text-charcoal-muted">{s.customer_phone}</p>
                  </td>
                  <td className="px-4 py-3 text-charcoal">{s.product_name} <span className="text-charcoal-muted">({s.variant_label})</span></td>
                  <td className="px-4 py-3 font-semibold">{s.quantity} {s.unit_name}</td>
                  <td className="px-4 py-3 text-charcoal-muted">
                    {s.frequency === 'daily' ? 'Daily' : (s.days_of_week ?? []).map((d) => WEEKDAY_LABELS[d - 1]).join(', ')}
                  </td>
                  <td className="px-4 py-3 text-charcoal-muted">{s.slot ?? '—'}</td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await setRecurringScheduleActive(s.id, !s.is_active);
                          await queryClient.invalidateQueries({ queryKey: ['admin-recurring-schedules'] });
                          toast.success(s.is_active ? 'Schedule paused.' : 'Schedule resumed.');
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Could not update schedule.');
                        }
                      }}
                      className={cn(
                        'relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer',
                        s.is_active ? 'bg-forest' : 'bg-charcoal/20'
                      )}
                      aria-label={s.is_active ? 'Pause schedule' : 'Resume schedule'}
                    >
                      <span className={cn('h-4 w-4 rounded-full bg-ivory transition-transform', s.is_active ? 'translate-x-6' : 'translate-x-1')} />
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => openEditForm(s)} className="rounded-lg border border-charcoal/15 p-2 hover:border-forest cursor-pointer" aria-label="Edit schedule">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm('Delete this recurring schedule? Past delivery records are kept.')) return;
                          try {
                            await deleteRecurringSchedule(s.id);
                            await queryClient.invalidateQueries({ queryKey: ['admin-recurring-schedules'] });
                            toast.success('Schedule deleted.');
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'Could not delete schedule.');
                          }
                        }}
                        className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        aria-label="Delete schedule"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
