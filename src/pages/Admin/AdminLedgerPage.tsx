import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpenCheck,
  Check,
  CheckSquare,
  Download,
  History,
  Pencil,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/common/Button';
import { Skeleton } from '@/components/common/LoadingStates';
import { useStoreProducts } from '@/hooks/useCatalog';
import {
  adminCreateManualDelivery,
  adminDeleteLedgerEntry,
  adminSaveLedgerEntry,
  adminSetLedgerPayment,
  fetchCustomerOptions,
  fetchLedgerAuditTrail,
  fetchLedgerEntries,
} from '@/services/deliveryLedgerService';
import { todayIsoDate } from '@/lib/deliverySchedule';
import { downloadCsv } from '@/lib/csv';
import { formatDateShort, formatDateTime, formatInr } from '@/lib/formatters';
import type {
  CustomerLedgerEntry,
  LedgerPaymentStatus,
} from '@/types/database';
import { cn } from '@/lib/utils';

const PAYMENT_META: Record<LedgerPaymentStatus, { label: string; badgeClass: string }> = {
  unpaid: { label: 'Unpaid', badgeClass: 'bg-rose-100 text-rose-800 border-rose-200' },
  partial: { label: 'Partial', badgeClass: 'bg-amber-100 text-amber-900 border-amber-300/70' },
  paid: { label: 'Paid', badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300/70' },
};

function monthStartIso(todayIso: string): string {
  return `${todayIso.slice(0, 7)}-01`;
}

export function AdminLedgerPage() {
  const queryClient = useQueryClient();
  const today = todayIsoDate();

  const [customerId, setCustomerId] = useState<string>('all');
  const [fromDate, setFromDate] = useState(() => monthStartIso(today));
  const [toDate, setToDate] = useState(() => today);
  const [paymentFilter, setPaymentFilter] = useState<'all' | LedgerPaymentStatus>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isSettling, setIsSettling] = useState(false);

  const [modalEntry, setModalEntry] = useState<CustomerLedgerEntry | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [auditEntry, setAuditEntry] = useState<CustomerLedgerEntry | null>(null);

  const { data: customerOptions = [] } = useQuery({
    queryKey: ['customer-options'],
    queryFn: fetchCustomerOptions,
  });

  const { data: entries = [], isLoading } = useQuery({
    queryKey: ['admin-ledger', customerId, fromDate, toDate, paymentFilter],
    queryFn: () =>
      fetchLedgerEntries({
        customerId: customerId === 'all' ? null : customerId,
        fromIso: fromDate,
        toIso: toDate,
        paymentStatus: paymentFilter,
      }),
  });

  const summary = useMemo(() => {
    const total = entries.reduce((s, e) => s + e.total_amount, 0);
    const collected = entries.reduce((s, e) => s + e.amount_paid, 0);
    const quantity = entries.reduce((s, e) => s + e.quantity, 0);
    return {
      total,
      collected,
      outstanding: Math.max(0, total - collected),
      quantity,
      count: entries.length,
    };
  }, [entries]);

  useEffect(() => {
    setSelectedIds([]);
  }, [customerId, fromDate, toDate, paymentFilter]);

  const allSelected = entries.length > 0 && selectedIds.length === entries.length;

  const toggleAll = () => {
    setSelectedIds(allSelected ? [] : entries.map((e) => e.id));
  };

  const toggleOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const settleSelected = async (status: LedgerPaymentStatus) => {
    if (selectedIds.length === 0) return;
    setIsSettling(true);
    try {
      const count = await adminSetLedgerPayment(selectedIds, status);
      await queryClient.invalidateQueries({ queryKey: ['admin-ledger'] });
      setSelectedIds([]);
      toast.success(`${count} ledger ${count === 1 ? 'entry' : 'entries'} marked as ${status}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update entries.');
    } finally {
      setIsSettling(false);
    }
  };

  const settleOne = async (entry: CustomerLedgerEntry) => {
    try {
      await adminSetLedgerPayment([entry.id], entry.payment_status === 'paid' ? 'unpaid' : 'paid');
      await queryClient.invalidateQueries({ queryKey: ['admin-ledger'] });
      toast.success(entry.payment_status === 'paid' ? 'Marked unpaid.' : 'Marked paid.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update entry.');
    }
  };

  const exportCsv = () => {
    downloadCsv(
      `bbms-ledger-${customerId === 'all' ? 'all-customers' : customerId.slice(0, 8)}-${fromDate}-to-${toDate}.csv`,
      [
        'Date',
        'Customer',
        'Phone',
        'Description',
        'Quantity',
        'Unit',
        'Price Per Unit (INR)',
        'Total (INR)',
        'Amount Paid (INR)',
        'Payment Status',
        'Source',
        'Notes',
      ],
      entries.map((e) => [
        e.entry_date,
        e.customer_name,
        e.customer_phone,
        e.description,
        e.quantity,
        e.unit ?? '',
        e.price_per_unit ?? '',
        e.total_amount,
        e.amount_paid,
        e.payment_status,
        e.source,
        e.notes ?? '',
      ])
    );
  };

  const outstandingCustomers = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; due: number; entries: number }>();
    for (const e of entries) {
      const due = e.total_amount - e.amount_paid;
      if (due <= 0) continue;
      const row = map.get(e.customer_id) ?? { name: e.customer_name, phone: e.customer_phone, due: 0, entries: 0 };
      row.due += due;
      row.entries += 1;
      map.set(e.customer_id, row);
    }
    return [...map.values()].sort((a, b) => b.due - a.due);
  }, [entries]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal flex items-center gap-3">
            <BookOpenCheck className="h-8 w-8 text-forest" /> Customer Ledger
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Customer-wise daily milk ledger. Every correction is captured in the audit trail —
            entries are never silently overwritten.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={entries.length === 0}
            leftIcon={<Download className="h-3.5 w-3.5" />}
          >
            Export CSV
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => { setModalEntry(null); setShowModal(true); }}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Record Manual Delivery
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="col-span-2 sm:col-span-1">
          <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Customer</label>
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="h-10 w-full rounded-xl border border-charcoal/15 bg-cream px-3 text-xs font-semibold">
            <option value="all">All customers</option>
            {customerOptions.map((c) => (
              <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">From</label>
          <input type="date" value={fromDate} max={toDate} onChange={(e) => setFromDate(e.target.value)} className="h-10 w-full rounded-xl border border-charcoal/15 bg-cream px-3 text-xs" />
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">To</label>
          <input type="date" value={toDate} min={fromDate} max={todayIsoDate()} onChange={(e) => setToDate(e.target.value)} className="h-10 w-full rounded-xl border border-charcoal/15 bg-cream px-3 text-xs" />
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Payment</label>
          <select value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as 'all' | LedgerPaymentStatus)} className="h-10 w-full rounded-xl border border-charcoal/15 bg-cream px-3 text-xs font-semibold">
            <option value="all">All statuses</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Partial</option>
            <option value="paid">Paid</option>
          </select>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Entries', value: String(summary.count) },
          { label: 'Delivered Value', value: formatInr(summary.total) },
          { label: 'Collected', value: formatInr(summary.collected) },
          { label: 'Outstanding', value: formatInr(summary.outstanding) },
        ].map((card) => (
          <div key={card.label} className="rounded-3xl border border-charcoal/10 bg-cream p-4">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">{card.label}</span>
            <p className="mt-1.5 font-serif text-2xl font-semibold text-charcoal">{card.value}</p>
          </div>
        ))}
      </div>

      {/* Quick settle toolbar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest/25 bg-forest/5 px-4 py-3">
          <p className="text-xs font-semibold text-forest">{selectedIds.length} selected</p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" isLoading={isSettling} onClick={() => void settleSelected('unpaid')}>Mark Unpaid</Button>
            <Button variant="primary" size="sm" isLoading={isSettling} onClick={() => void settleSelected('paid')} leftIcon={<Check className="h-3.5 w-3.5" />}>Mark Paid</Button>
          </div>
        </div>
      )}

      {/* Outstanding dues by customer (within filter window) */}
      {outstandingCustomers.length > 0 && (
        <div className="rounded-3xl border border-amber-300/60 bg-amber-50/60 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-900">Outstanding Dues in Window</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {outstandingCustomers.map((c) => (
              <span key={`${c.name}-${c.phone}`} className="rounded-full border border-amber-300 bg-cream px-3 py-1.5 text-[11px] font-semibold text-amber-900">
                {c.name}: {formatInr(c.due)} ({c.entries})
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Entries table */}
      <div className="rounded-3xl border border-charcoal/10 bg-cream overflow-hidden">
        {isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : entries.length === 0 ? (
          <p className="p-10 text-center text-xs text-charcoal-muted">
            No ledger entries for the selected filters yet. Completed online, recurring and manual deliveries appear here automatically.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-ivory uppercase text-[10px] text-charcoal-subtle">
                <tr>
                  <th className="px-3 py-3 w-10">
                    <button type="button" onClick={toggleAll} className="cursor-pointer" aria-label="Select all">
                      {allSelected ? <CheckSquare className="h-4 w-4 text-forest" /> : <Square className="h-4 w-4" />}
                    </button>
                  </th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Customer</th>
                  <th className="px-3 py-3">Description</th>
                  <th className="px-3 py-3 text-right">Qty</th>
                  <th className="px-3 py-3 text-right">Rate</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3 text-right">Due</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {entries.map((entry) => {
                  const due = Math.max(0, entry.total_amount - entry.amount_paid);
                  const selected = selectedIds.includes(entry.id);
                  const meta = PAYMENT_META[entry.payment_status];
                  return (
                    <tr key={entry.id} className={cn(selected && 'bg-forest/5')}>
                      <td className="px-3 py-3">
                        <button type="button" onClick={() => toggleOne(entry.id)} className="cursor-pointer" aria-label="Select entry">
                          {selected ? <CheckSquare className="h-4 w-4 text-forest" /> : <Square className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">{formatDateShort(entry.entry_date)}</td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-charcoal">{entry.customer_name}</p>
                        <p className="text-[10px] text-charcoal-muted">{entry.customer_phone}</p>
                      </td>
                      <td className="px-3 py-3 max-w-[220px]">
                        <p className="line-clamp-2 text-charcoal">{entry.description}</p>
                        {(entry.source === 'recurring' || entry.source === 'online_order' || entry.source === 'manual') && (
                          <span className="mt-0.5 inline-block rounded-full bg-forest/10 px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wider text-forest">{entry.source === 'online_order' ? 'Online order' : entry.source === 'recurring' ? 'Recurring' : 'Manual'}</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{entry.quantity} {entry.unit ?? ''}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{entry.price_per_unit !== null ? formatInr(entry.price_per_unit) : '—'}</td>
                      <td className="px-3 py-3 text-right font-semibold whitespace-nowrap">{formatInr(entry.total_amount)}</td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">{due > 0 ? formatInr(due) : '—'}</td>
                      <td className="px-3 py-3">
                        <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-semibold', meta.badgeClass)}>{meta.label}</span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex justify-end gap-1.5">
                          <button type="button" onClick={() => void settleOne(entry)} className="rounded-lg border border-emerald-200 p-2 text-emerald-700 hover:bg-emerald-50 cursor-pointer" title={entry.payment_status === 'paid' ? 'Mark unpaid' : 'Mark paid'}>
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => { setModalEntry(entry); setShowModal(true); }} className="rounded-lg border border-charcoal/15 p-2 hover:border-forest cursor-pointer" aria-label="Edit entry">
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => setAuditEntry(entry)} className="rounded-lg border border-charcoal/15 p-2 hover:border-forest cursor-pointer" aria-label="View audit trail">
                            <History className="h-3.5 w-3.5" />
                          </button>
                          {!entry.order_id && !entry.delivery_record_id && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm('Delete this standalone legacy adjustment? The audit trail will retain the deletion.')) return;
                                try {
                                  await adminDeleteLedgerEntry(entry.id);
                                  await queryClient.invalidateQueries({ queryKey: ['admin-ledger'] });
                                  toast.success('Adjustment deleted (audit trail retained).');
                                } catch (err) {
                                  toast.error(err instanceof Error ? err.message : 'Could not delete entry.');
                                }
                              }}
                              className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                              aria-label="Delete standalone adjustment"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <LedgerEntryModal
          entry={modalEntry}
          customerOptions={customerOptions}
          defaultCustomerId={customerId === 'all' ? '' : customerId}
          onClose={() => setShowModal(false)}
          onSaved={async () => {
            setShowModal(false);
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['admin-ledger'] }),
              queryClient.invalidateQueries({ queryKey: ['admin-ledger-outstanding'] }),
              queryClient.invalidateQueries({ queryKey: ['admin-deliveries'] }),
              queryClient.invalidateQueries({ queryKey: ['admin-inventory-movements'] }),
              queryClient.invalidateQueries({ queryKey: ['products'] }),
            ]);
          }}
        />
      )}

      {auditEntry && <AuditTrailModal entry={auditEntry} onClose={() => setAuditEntry(null)} />}
    </div>
  );
}

/* ============================================================================
 * ADD / EDIT LEDGER ENTRY MODAL
 * ============================================================================ */
function LedgerEntryModal({
  entry,
  customerOptions,
  defaultCustomerId,
  onClose,
  onSaved,
}: {
  entry: CustomerLedgerEntry | null;
  customerOptions: Array<{ id: string; name: string; phone: string }>;
  defaultCustomerId: string;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const { data: products = [] } = useStoreProducts(true);
  const [customerId, setCustomerId] = useState(entry?.customer_id ?? defaultCustomerId);
  const [entryDate, setEntryDate] = useState(entry?.entry_date ?? todayIsoDate());
  const [variantId, setVariantId] = useState(entry?.variant_id ?? '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [quantity, setQuantity] = useState(String(entry?.quantity ?? 1));
  const [unit, setUnit] = useState(entry?.unit ?? '');
  const [price, setPrice] = useState(entry?.price_per_unit !== null && entry?.price_per_unit !== undefined ? String(entry.price_per_unit) : '');
  const [paymentStatus, setPaymentStatus] = useState<LedgerPaymentStatus>(entry?.payment_status ?? 'unpaid');
  const [amountPaid, setAmountPaid] = useState(entry ? String(entry.amount_paid) : '0');
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [isSaving, setIsSaving] = useState(false);

  const variantGroups = useMemo(
    () =>
      products
        .map((product) => ({ product, variants: product.variants }))
        .filter((group) => group.variants.length > 0),
    [products]
  );

  const totalPreview = useMemo(() => {
    const q = Number(quantity);
    const p = Number(price);
    if (!Number.isFinite(q) || !Number.isFinite(p)) return 0;
    return Math.round(q * p * 100) / 100;
  }, [quantity, price]);

  const applyVariant = (id: string) => {
    setVariantId(id);
    for (const group of variantGroups) {
      const variant = group.variants.find((v) => v.id === id);
      if (variant) {
        setDescription(`${group.product.name} (${variant.label})`);
        setUnit(variant.unit_name);
        if (variant.price_inr !== null && variant.price_inr !== undefined) {
          setPrice(String(variant.price_inr));
        }
        return;
      }
    }
  };

  const handleSave = async () => {
    const qty = Number(quantity);
    if (!entry && !customerId) return toast.error('Select a customer.');
    if (!Number.isFinite(qty) || qty < 0) return toast.error('Quantity must be zero or more.');
    const priceValue = price.trim() === '' ? null : Number(price);
    if (priceValue !== null && (!Number.isFinite(priceValue) || priceValue < 0)) {
      return toast.error('Enter a valid price per unit.');
    }
    if (!entry && qty <= 0) return toast.error('Delivered quantity must be greater than zero.');
    if (!entry && !variantId) return toast.error('Select a priced product variant. Manual deliveries must use a catalogue variant so stock can be validated.');
    if (entry && !description.trim()) return toast.error('Add a description for the entry.')

    setIsSaving(true);
    try {
      if (entry) {
        await adminSaveLedgerEntry({
          entryId: entry.id,
          entryDate,
          variantId: variantId || null,
          description: description.trim(),
          quantity: qty,
          unit: unit.trim() || null,
          pricePerUnit: priceValue,
          paymentStatus,
          amountPaid: paymentStatus === 'partial' ? Number(amountPaid) || 0 : null,
          notes: notes.trim() || null,
        });
      } else {
        await adminCreateManualDelivery({
          customerId,
          variantId,
          quantity: qty,
          deliveryDate: entryDate,
          notes: notes.trim() || null,
        });
      }
      toast.success(entry ? 'Ledger entry corrected.' : 'Manual delivery recorded and stock deducted.');
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save entry.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-charcoal/55 p-4 overflow-y-auto">
      <div className="my-8 w-full max-w-2xl rounded-3xl bg-cream p-6 sm:p-8 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-charcoal/10 pb-4">
          <h3 className="font-serif text-2xl text-charcoal">{entry ? 'Correct Ledger Entry' : 'Record Manual Delivery'}</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-ivory cursor-pointer" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Customer *</label>
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} disabled={Boolean(entry)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs disabled:opacity-60">
              <option value="">Select customer</option>
              {customerOptions.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.phone ? ` · ${c.phone}` : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Delivery Date</label>
            <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs" />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Product Variant *</label>
            <select value={variantId} onChange={(e) => applyVariant(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs">
              <option value="">Select product variant</option>
              {variantGroups.map((group) => (
                <optgroup key={group.product.id} label={group.product.name}>
                  {group.variants.map((variant) => (
                    <option key={variant.id} value={variant.id}>{variant.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Description *</label>
            <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Buffalo Milk (1 Litre)" disabled={!entry} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs disabled:opacity-70" />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Quantity *</label>
            <input type="number" min={0} step="0.25" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs" />
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Unit</label>
            <input type="text" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="Litre / kg / packet" disabled={!entry} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs disabled:opacity-70" />
          </div>
          {entry && (
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Price per Unit (₹)</label>
              <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs" />
            </div>
          )}
          <div>
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Computed Total</label>
            <p className="h-11 flex items-center rounded-xl border border-charcoal/10 bg-ivory px-3 font-serif text-lg font-semibold text-forest">{formatInr(totalPreview)}</p>
          </div>
          {entry && (
            <>
              <div>
                <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Payment Status</label>
                <select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as LedgerPaymentStatus)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs">
                  <option value="unpaid">Unpaid</option>
                  <option value="partial">Partial</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              {paymentStatus === 'partial' && (
                <div>
                  <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Amount Paid (₹)</label>
                  <input type="number" min={0} step="0.01" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs" />
                </div>
              )}
            </>
          )}
          <div className="sm:col-span-2">
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">Notes</label>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note for this entry" className="h-11 w-full rounded-xl border border-charcoal/20 bg-ivory px-3 text-xs" />
          </div>
        </div>

        {!entry && (
          <p className="rounded-xl bg-forest/5 p-3 text-xs text-charcoal-muted">The database will use the current catalogue price and verify available stock. If stock is insufficient, the delivery is blocked; no override is available.</p>
        )}

        <div className="flex justify-end gap-2 border-t border-charcoal/10 pt-4">
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" isLoading={isSaving} onClick={() => void handleSave()}>
            {entry ? 'Save Correction' : 'Record Delivery'}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * AUDIT TRAIL MODAL
 * ============================================================================ */
function AuditTrailModal({
  entry,
  onClose,
}: {
  entry: CustomerLedgerEntry;
  onClose: () => void;
}) {
  const { data: audit = [], isLoading } = useQuery({
    queryKey: ['ledger-audit', entry.id],
    queryFn: () => fetchLedgerAuditTrail(entry.id),
  });

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-charcoal/55 p-4 overflow-y-auto">
      <div className="my-8 w-full max-w-2xl rounded-3xl bg-cream p-6 sm:p-8 shadow-2xl max-h-[85vh] overflow-y-auto">
        <div className="flex items-start justify-between border-b border-charcoal/10 pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle">Audit Trail</p>
            <h3 className="mt-1 font-serif text-2xl text-charcoal">{entry.description}</h3>
            <p className="text-xs text-charcoal-muted">{entry.customer_name} · {formatDateShort(entry.entry_date)}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-ivory cursor-pointer" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-3">
          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : audit.length === 0 ? (
            <p className="text-xs text-charcoal-muted">No audit records found for this entry.</p>
          ) : (
            audit.map((row) => (
              <div key={row.id} className="rounded-2xl border border-charcoal/10 bg-ivory p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-forest/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-forest">
                    {row.action}
                  </span>
                  <span className="text-[10px] text-charcoal-muted">{formatDateTime(row.created_at)}</span>
                </div>
                {row.action !== 'insert' && row.old_values && (
                  <div className="mt-2">
                    <p className="text-[9px] font-semibold uppercase text-charcoal-subtle">Previous</p>
                    <pre className="mt-1 max-h-32 overflow-auto rounded-xl bg-cream p-2 text-[10px] text-charcoal-muted whitespace-pre-wrap">
                      {JSON.stringify(row.old_values, null, 2)}
                    </pre>
                  </div>
                )}
                {row.new_values && (
                  <div className="mt-2">
                    <p className="text-[9px] font-semibold uppercase text-charcoal-subtle">New</p>
                    <pre className="mt-1 max-h-32 overflow-auto rounded-xl bg-cream p-2 text-[10px] text-charcoal-muted whitespace-pre-wrap">
                      {JSON.stringify(row.new_values, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
