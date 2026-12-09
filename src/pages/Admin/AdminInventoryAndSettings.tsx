import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, History } from 'lucide-react';
import { toast } from 'sonner';
import {
  adjustVariantInventoryAdmin,
  fetchBusinessSettings,
  fetchInventoryMovementsAdmin,
  fetchStoreProducts,
  updateBusinessSettings,
} from '@/services/catalogService';
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/forms/Input';
import { formatDateTime } from '@/lib/formatters';
import type { InventoryMovementType } from '@/types/database';
import { cn } from '@/lib/utils';

/* ============================================================================
 * 7. ADMIN INVENTORY MANAGEMENT (/admin/inventory)
 * ============================================================================ */
export function AdminInventoryPage() {
  const queryClient = useQueryClient();
  const { data: products = [] } = useQuery({
    queryKey: ['products', { includeInactive: true }],
    queryFn: () => fetchStoreProducts(true),
  });
  const { data: movements = [] } = useQuery({
    queryKey: ['admin-inventory-movements'],
    queryFn: () => fetchInventoryMovementsAdmin(50),
  });

  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [newQty, setNewQty] = useState<string>('0');
  const [newThreshold, setNewThreshold] = useState<string>('10');
  const [moveType, setMoveType] = useState<InventoryMovementType>('restock');
  const [note, setNote] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const flatVariants = useMemo(() => {
    return products.flatMap((p) =>
      p.variants.map((v) => ({
        productName: p.name,
        variant: v,
      }))
    );
  }, [products]);

  const visibleVariants = useMemo(() => {
    return flatVariants.filter(({ variant }) => {
      if (stockFilter === 'out') return (variant.physical_stock_quantity ?? variant.stock_quantity) === 0;
      if (stockFilter === 'low') {
        return (
          (variant.physical_stock_quantity ?? variant.stock_quantity) > 0 && (variant.physical_stock_quantity ?? variant.stock_quantity) <= variant.low_stock_threshold
        );
      }
      return true;
    });
  }, [flatVariants, stockFilter]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVariantId) return;
    setIsSaving(true);
    try {
      await adjustVariantInventoryAdmin({
        variantId: selectedVariantId,
        newQuantity: Number(newQty) || 0,
        lowStockThreshold: Number(newThreshold) || 10,
        movementType: moveType,
        note: note.trim() || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-inventory-movements'] });
      toast.success('Inventory updated and logged.');
      setSelectedVariantId('');
      setNote('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to adjust stock.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Inventory Control
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Monitor variant stock levels, low-stock alerts, and audit every inventory movement.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {(
            [
              { id: 'all', label: 'All Variants' },
              { id: 'low', label: 'Low Stock' },
              { id: 'out', label: 'Out of Stock' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStockFilter(f.id)}
              className={cn(
                'rounded-full px-3.5 py-1.5 text-xs font-semibold cursor-pointer',
                stockFilter === f.id
                  ? 'bg-forest text-ivory'
                  : 'bg-cream border border-charcoal/15 text-charcoal'
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Adjustment Modal/Card */}
      {selectedVariantId && (
        <form
          onSubmit={handleAdjust}
          className="rounded-3xl border border-forest/25 bg-cream p-6 space-y-4"
        >
          <h2 className="font-serif text-2xl font-medium text-charcoal">Adjust Variant Stock</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <Input
              label="New Stock Quantity"
              type="number"
              min="0"
              value={newQty}
              onChange={(e) => setNewQty(e.target.value)}
            />
            <Input
              label="Low-Stock Alert Threshold"
              type="number"
              min="0"
              value={newThreshold}
              onChange={(e) => setNewThreshold(e.target.value)}
            />
            <div>
              <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">
                Movement Reason
              </label>
              <select
                value={moveType}
                onChange={(e) => setMoveType(e.target.value as InventoryMovementType)}
                className="h-12 w-full rounded-2xl border border-charcoal/15 bg-ivory px-3 text-xs font-semibold"
              >
                <option value="restock">Morning / Batch Restock</option>
                <option value="adjustment">Manual Stock Count Adjustment</option>
                <option value="initial">Opening Stock</option>
              </select>
            </div>
            <Input
              label="Audit Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <div className="flex gap-3">
            <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
              Confirm Stock Update
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSelectedVariantId('')}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {/* Stock Table */}
      <div className="rounded-3xl border border-charcoal/10 bg-cream overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-ivory text-[10px] uppercase tracking-wider text-charcoal-subtle">
              <tr>
                <th className="px-4 py-3.5">Product</th>
                <th className="px-4 py-3.5">Variant</th>
                <th className="px-4 py-3.5">Stock Qty</th>
                <th className="px-4 py-3.5">Alert Threshold</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {visibleVariants.map(({ productName, variant }) => {
                const isOut = (variant.physical_stock_quantity ?? variant.stock_quantity) === 0;
                const isLow =
                  !isOut && (variant.physical_stock_quantity ?? variant.stock_quantity) <= variant.low_stock_threshold;

                return (
                  <tr key={variant.id}>
                    <td className="px-4 py-3.5 font-semibold text-charcoal">{productName}</td>
                    <td className="px-4 py-3.5">{variant.label}</td>
                    <td className="px-4 py-3.5 font-mono font-bold">{(variant.physical_stock_quantity ?? variant.stock_quantity)}</td>
                    <td className="px-4 py-3.5 text-charcoal-muted">
                      ≤ {variant.low_stock_threshold}
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={cn(
                          'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                          isOut
                            ? 'bg-rose-100 text-rose-800'
                            : isLow
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-50 text-emerald-800'
                        )}
                      >
                        {isOut ? 'Out of Stock' : isLow ? 'Low Stock' : 'Healthy'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setSelectedVariantId(variant.id);
                          setNewQty(String((variant.physical_stock_quantity ?? variant.stock_quantity)));
                          setNewThreshold(String(variant.low_stock_threshold));
                        }}
                      >
                        Adjust Stock
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Inventory Movement History */}
      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
        <div className="flex items-center gap-2 mb-4">
          <History className="h-4 w-4 text-forest" />
          <h2 className="font-serif text-2xl font-medium text-charcoal">
            Inventory Movement History
          </h2>
        </div>

        {movements.length === 0 ? (
          <p className="text-xs text-charcoal-muted">
            Stock restocks, adjustments, order reservations, and cancellation restorations appear
            here automatically.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Product & Variant</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Delta</th>
                  <th className="py-2 pr-3">Balance</th>
                  <th className="py-2">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 pr-3 text-charcoal-muted">
                      {formatDateTime(m.created_at)}
                    </td>
                    <td className="py-2.5 pr-3 font-medium">
                      {m.product_name} ({m.variant_label})
                    </td>
                    <td className="py-2.5 pr-3 uppercase text-[10px] font-semibold">
                      {m.movement_type}
                    </td>
                    <td
                      className={cn(
                        'py-2.5 pr-3 font-mono font-bold',
                        m.quantity_delta > 0 ? 'text-emerald-700' : 'text-rose-700'
                      )}
                    >
                      {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                    </td>
                    <td className="py-2.5 pr-3 font-mono">
                      {m.previous_quantity} → {m.new_quantity}
                    </td>
                    <td className="py-2.5 text-charcoal-muted">{m.note || '—'}</td>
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
 * 9. ADMIN BUSINESS SETTINGS (/admin/settings)
 * ============================================================================ */
export function AdminSettingsPage() {
  const queryClient = useQueryClient();
  const { data: settings } = useQuery({
    queryKey: ['business-settings'],
    queryFn: fetchBusinessSettings,
  });

  const { data: messages = [] } = useQuery({
    queryKey: ['admin-contact-messages'],
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return [];
      const { data } = await supabase
        .from('contact_messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);
      return (data ?? []) as Record<string, unknown>[];
    },
  });

  const [businessName, setBusinessName] = useState('');
  const [supportPhone, setSupportPhone] = useState('');
  const [supportEmail, setSupportEmail] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storeCity, setStoreCity] = useState('');
  const [storeState, setStoreState] = useState('');
  const [storePincode, setStorePincode] = useState('');
  const [serviceablePincodesText, setServiceablePincodesText] = useState('');
  const [deliveryCharge, setDeliveryCharge] = useState('0');
  const [freeThreshold, setFreeThreshold] = useState('');
  const [orderPrefix, setOrderPrefix] = useState('BBMS');
  const [minimumOrderAmount, setMinimumOrderAmount] = useState('0');
  const [taxPercent, setTaxPercent] = useState('0');
  const [operatingDays, setOperatingDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 7]);
  const [deliverySlotsText, setDeliverySlotsText] = useState('');
  const [isDeliveryEnabled, setIsDeliveryEnabled] = useState(true);
  const [isPickupEnabled, setIsPickupEnabled] = useState(true);
  const [isCodEnabled, setIsCodEnabled] = useState(true);
  const [isPayAtPickupEnabled, setIsPayAtPickupEnabled] = useState(true);
  const [isRazorpayEnabled, setIsRazorpayEnabled] = useState(false);
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setBusinessName(settings.business_name);
    setSupportPhone(settings.support_phone);
    setSupportEmail(settings.support_email);
    setStoreAddress(settings.store_address);
    setStoreCity(settings.city ?? '');
    setStoreState(settings.state ?? '');
    setStorePincode(settings.pincode ?? '');
    setServiceablePincodesText((settings.serviceable_pincodes ?? []).join('\n'));
    setDeliveryCharge(String(settings.delivery_charge_inr));
    setFreeThreshold(
      settings.free_delivery_threshold_inr !== null
        ? String(settings.free_delivery_threshold_inr)
        : ''
    );
    setOrderPrefix(settings.order_prefix);
    setMinimumOrderAmount(String(settings.minimum_order_amount_inr ?? 0));
    setTaxPercent(String(settings.tax_percent ?? 0));
    setOperatingDays(
      Array.isArray(settings.operating_days_of_week) && settings.operating_days_of_week.length > 0
        ? [...settings.operating_days_of_week]
        : [1, 2, 3, 4, 5, 6, 7]
    );
    setDeliverySlotsText((settings.delivery_slots ?? []).join('\n'));
    setIsDeliveryEnabled(settings.is_delivery_enabled);
    setIsPickupEnabled(settings.is_pickup_enabled);
    setIsCodEnabled(settings.is_cod_enabled);
    setIsPayAtPickupEnabled(settings.is_pay_at_pickup_enabled);
    setIsRazorpayEnabled(settings.is_razorpay_enabled);
    setRazorpayKeyId(settings.razorpay_key_id ?? '');
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await updateBusinessSettings({
        business_name: businessName.trim(),
        support_phone: supportPhone.trim(),
        support_email: supportEmail.trim(),
        store_address: storeAddress.trim(),
        city: storeCity.trim(),
        state: storeState.trim(),
        pincode: storePincode.trim(),
        serviceable_pincodes: serviceablePincodesText
          .split(/[\n,]+/)
          .map((line) => line.trim())
          .filter((line) => /^[1-9][0-9]{5}$/.test(line)),
        delivery_charge_inr: Number(deliveryCharge) || 0,
        free_delivery_threshold_inr:
          freeThreshold.trim() === '' ? null : Number(freeThreshold),
        order_prefix: orderPrefix.trim() || 'BBMS',
        minimum_order_amount_inr: Math.max(0, Number(minimumOrderAmount) || 0),
        tax_percent: Math.min(100, Math.max(0, Number(taxPercent) || 0)),
        operating_days_of_week: [...operatingDays].sort((a, b) => a - b),
        delivery_slots: deliverySlotsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        is_delivery_enabled: isDeliveryEnabled,
        is_pickup_enabled: isPickupEnabled,
        is_cod_enabled: isCodEnabled,
        is_pay_at_pickup_enabled: isPayAtPickupEnabled,
        is_razorpay_enabled: isRazorpayEnabled,
        razorpay_key_id: razorpayKeyId.trim() || null,
      });
      await queryClient.invalidateQueries({ queryKey: ['business-settings'] });
      toast.success('Business settings updated.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
          Business Settings
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
          Configure Pune delivery fees, fulfillment modes, payment methods, and store details.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-8 space-y-6"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Business Name"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
          />
          <Input
            label="Support Phone / Optional WhatsApp"
            value={supportPhone}
            onChange={(e) => setSupportPhone(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Support Email"
            type="email"
            value={supportEmail}
            onChange={(e) => setSupportEmail(e.target.value)}
          />
          <Input
            label="Order Number Prefix"
            value={orderPrefix}
            onChange={(e) => setOrderPrefix(e.target.value)}
          />
        </div>

        <Input
          label="Store / Pickup Address (Pune)"
          value={storeAddress}
          onChange={(e) => setStoreAddress(e.target.value)}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Input
            label="City"
            value={storeCity}
            onChange={(e) => setStoreCity(e.target.value)}
          />
          <Input
            label="State"
            value={storeState}
            onChange={(e) => setStoreState(e.target.value)}
          />
          <Input
            label="Store Pincode"
            inputMode="numeric"
            value={storePincode}
            onChange={(e) => setStorePincode(e.target.value)}
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-charcoal-subtle">
            Serviceable Delivery Pincodes (one per line, or comma-separated)
          </label>
          <textarea
            className="mt-2 w-full rounded-2xl border border-charcoal/12 bg-ivory px-4 py-3 text-sm text-charcoal placeholder:text-charcoal-muted focus:outline-none focus:ring-2 focus:ring-primary/40 min-h-[96px]"
            placeholder={'Leave EMPTY to serve all pincodes.\nOr list the pincodes you deliver to, e.g.\n411001\n411018\n411033'}
            value={serviceablePincodesText}
            onChange={(e) => setServiceablePincodesText(e.target.value)}
          />
          <p className="mt-1 text-[11px] text-charcoal-muted">
            Home delivery is only accepted for these pincodes; shop pickup is always available.
            Invalid entries are ignored when saving. Enforced server-side in{' '}
            <code>place_order</code>.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Home Delivery Charge (₹ INR)"
            type="number"
            min="0"
            step="0.01"
            value={deliveryCharge}
            onChange={(e) => setDeliveryCharge(e.target.value)}
          />
          <Input
            label="Free Delivery Threshold (₹ INR, leave blank for none)"
            type="number"
            min="0"
            step="0.01"
            value={freeThreshold}
            onChange={(e) => setFreeThreshold(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Input
            label="Minimum Order Amount (₹ INR, 0 = no minimum)"
            type="number"
            min="0"
            step="0.01"
            value={minimumOrderAmount}
            onChange={(e) => setMinimumOrderAmount(e.target.value)}
          />
          <Input
            label="Tax Percent on Orders (0 = no tax; fresh dairy usually 0%)"
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={taxPercent}
            onChange={(e) => setTaxPercent(e.target.value)}
          />
        </div>

        <div className="rounded-2xl border border-charcoal/12 bg-ivory p-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-charcoal-subtle">
            Operating Days & Delivery Slots
          </p>
          <p className="text-[11px] text-charcoal-muted">
            Customers can only choose delivery dates on operating days. Slots appear at checkout and
            are enforced server-side in <code>place_order</code>.
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              { isodow: 1, label: 'Mon' },
              { isodow: 2, label: 'Tue' },
              { isodow: 3, label: 'Wed' },
              { isodow: 4, label: 'Thu' },
              { isodow: 5, label: 'Fri' },
              { isodow: 6, label: 'Sat' },
              { isodow: 7, label: 'Sun' },
            ].map((day) => {
              const active = operatingDays.includes(day.isodow);
              return (
                <button
                  key={day.isodow}
                  type="button"
                  onClick={() =>
                    setOperatingDays((prev) =>
                      prev.includes(day.isodow)
                        ? prev.filter((d) => d !== day.isodow)
                        : [...prev, day.isodow]
                    )
                  }
                  className={cn(
                    'h-9 rounded-xl border px-3.5 text-xs font-semibold transition-colors cursor-pointer',
                    active
                      ? 'border-forest bg-forest text-ivory'
                      : 'border-charcoal/15 text-charcoal-muted hover:border-forest'
                  )}
                  aria-pressed={active}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
          <div>
            <label className="block text-[10px] font-semibold uppercase text-charcoal-subtle mb-1">
              Delivery Slots (one per line)
            </label>
            <textarea
              rows={3}
              value={deliverySlotsText}
              onChange={(e) => setDeliverySlotsText(e.target.value)}
              placeholder={'Morning (6 AM – 9 AM)\nEvening (5 PM – 8 PM)'}
              className="w-full rounded-2xl border border-charcoal/15 bg-cream p-3 text-xs text-charcoal focus:border-forest focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-charcoal/10">
          <div className="space-y-2.5 text-xs text-charcoal">
            <p className="font-semibold uppercase tracking-wider text-charcoal-subtle">
              Fulfillment Channels
            </p>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isDeliveryEnabled}
                onChange={(e) => setIsDeliveryEnabled(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Enable Pune Home Delivery</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPickupEnabled}
                onChange={(e) => setIsPickupEnabled(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Enable Shop Counter Pickup</span>
            </label>
          </div>

          <div className="space-y-2.5 text-xs text-charcoal">
            <p className="font-semibold uppercase tracking-wider text-charcoal-subtle">
              Payment Methods
            </p>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isCodEnabled}
                onChange={(e) => setIsCodEnabled(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Enable Cash on Delivery (COD)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPayAtPickupEnabled}
                onChange={(e) => setIsPayAtPickupEnabled(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Enable Pay at Pickup</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isRazorpayEnabled}
                onChange={(e) => setIsRazorpayEnabled(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>
                Enable Razorpay Online Gateway (Only after Edge Functions & secrets are deployed)
              </span>
            </label>
          </div>
        </div>

        {isRazorpayEnabled && (
          <Input
            label="Razorpay Public Key ID (rzp_live_... or rzp_test_... — Secret stays in Edge Function env)"
            value={razorpayKeyId}
            onChange={(e) => setRazorpayKeyId(e.target.value)}
          />
        )}

        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isSaving}
          leftIcon={<Check className="h-4 w-4" />}
        >
          Save Business Settings
        </Button>
      </form>

      {/* Customer Support Enquiries */}
      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
        <h2 className="font-serif text-2xl font-medium text-charcoal mb-4">
          Support & Bulk Enquiries ({messages.length})
        </h2>
        {messages.length === 0 ? (
          <p className="text-xs text-charcoal-muted">
            Messages submitted via /contact appear here.
          </p>
        ) : (
          <div className="divide-y divide-charcoal/8 text-xs space-y-3">
            {messages.map((m) => (
              <div key={String(m.id)} className="pt-3 first:pt-0">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-semibold text-charcoal">
                    {String(m.full_name)} ({String(m.phone)}) — {String(m.subject)}
                  </span>
                  <span className="text-charcoal-subtle">
                    {formatDateTime(String(m.created_at))}
                  </span>
                </div>
                <p className="mt-1 text-charcoal-muted">{String(m.message)}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
