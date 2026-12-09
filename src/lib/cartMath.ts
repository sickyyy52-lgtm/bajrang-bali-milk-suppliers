import type { FulfillmentMethod } from '@/types/database';

export interface CartSettingsLike {
  delivery_charge_inr?: number | null;
  free_delivery_threshold_inr?: number | null;
  minimum_order_amount_inr?: number | null;
  tax_percent?: number | null;
}

export interface CartTotals {
  subtotalInr: number;
  taxPercent: number;
  taxInr: number;
  deliveryChargeInr: number;
  totalInr: number;
  minimumOrderAmountInr: number;
  meetsMinimumOrder: boolean;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Server mirrors this in place_order(); anything the browser computes is advisory only. */
export function computeTaxInr(subtotalInr: number, taxPercent: number | null | undefined): number {
  const rate = Number(taxPercent ?? 0);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  return round2((Math.max(0, subtotalInr) * rate) / 100);
}

export function computeDeliveryCharge(
  subtotalInr: number,
  method: FulfillmentMethod,
  settings: CartSettingsLike | null | undefined,
  itemCount = 1
): number {
  if (method === 'shop_pickup') return 0;
  if (itemCount <= 0) return 0;
  const fee = Number(settings?.delivery_charge_inr ?? 0);
  const threshold = settings?.free_delivery_threshold_inr;
  if (threshold !== null && threshold !== undefined && subtotalInr >= Number(threshold)) {
    return 0;
  }
  return Number.isFinite(fee) && fee > 0 ? round2(fee) : 0;
}

export function computeCartTotals(
  subtotalInr: number,
  method: FulfillmentMethod,
  settings: CartSettingsLike | null | undefined,
  itemCount = 1
): CartTotals {
  const subtotal = round2(Math.max(0, subtotalInr));
  const taxPercent = Number(settings?.tax_percent ?? 0) || 0;
  const taxInr = computeTaxInr(subtotal, taxPercent);
  const deliveryChargeInr = computeDeliveryCharge(subtotal, method, settings, itemCount);
  const minimumOrderAmountInr = Number(settings?.minimum_order_amount_inr ?? 0) || 0;

  return {
    subtotalInr: subtotal,
    taxPercent,
    taxInr,
    deliveryChargeInr,
    totalInr: round2(subtotal + taxInr + deliveryChargeInr),
    minimumOrderAmountInr,
    meetsMinimumOrder: minimumOrderAmountInr <= 0 || subtotal >= minimumOrderAmountInr,
  };
}
