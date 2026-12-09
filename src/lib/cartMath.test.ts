import { describe, expect, it } from 'vitest';
import {
  computeCartTotals,
  computeDeliveryCharge,
  computeTaxInr,
  round2,
} from '@/lib/cartMath';

const baseSettings = {
  delivery_charge_inr: 40,
  free_delivery_threshold_inr: 500,
  minimum_order_amount_inr: 0,
  tax_percent: 0,
};

describe('round2', () => {
  it('rounds to 2 decimals safely', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(100)).toBe(100);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });
});

describe('computeTaxInr', () => {
  it('returns 0 when tax is disabled or absent', () => {
    expect(computeTaxInr(1000, 0)).toBe(0);
    expect(computeTaxInr(1000, null)).toBe(0);
    expect(computeTaxInr(1000, undefined)).toBe(0);
  });

  it('computes percentage tax rounded to 2 decimals', () => {
    expect(computeTaxInr(1000, 5)).toBe(50);
    expect(computeTaxInr(333.33, 18)).toBe(60);
    expect(computeTaxInr(84, 12)).toBe(10.08);
  });

  it('never taxes a negative subtotal', () => {
    expect(computeTaxInr(-100, 5)).toBe(0);
  });
});

describe('computeDeliveryCharge', () => {
  it('is free for shop pickup regardless of subtotal', () => {
    expect(computeDeliveryCharge(100, 'shop_pickup', baseSettings)).toBe(0);
  });

  it('is free for an empty cart', () => {
    expect(computeDeliveryCharge(0, 'home_delivery', baseSettings, 0)).toBe(0);
  });

  it('charges the configured fee below the free-delivery threshold', () => {
    expect(computeDeliveryCharge(499.99, 'home_delivery', baseSettings)).toBe(40);
  });

  it('waives the fee exactly at the free-delivery threshold', () => {
    expect(computeDeliveryCharge(500, 'home_delivery', baseSettings)).toBe(0);
  });

  it('handles a missing free-delivery threshold', () => {
    const settings = { ...baseSettings, free_delivery_threshold_inr: null };
    expect(computeDeliveryCharge(100000, 'home_delivery', settings)).toBe(40);
  });
});

describe('computeCartTotals', () => {
  it('totals subtotal + tax + delivery', () => {
    const totals = computeCartTotals(
      400,
      'home_delivery',
      { ...baseSettings, tax_percent: 5 },
      2
    );
    expect(totals.taxInr).toBe(20);
    expect(totals.deliveryChargeInr).toBe(40);
    expect(totals.totalInr).toBe(460);
    expect(totals.meetsMinimumOrder).toBe(true);
  });

  it('flags orders below the configured minimum order amount', () => {
    const settings = { ...baseSettings, minimum_order_amount_inr: 250 };
    expect(computeCartTotals(200, 'home_delivery', settings, 1).meetsMinimumOrder).toBe(false);
    expect(computeCartTotals(250, 'home_delivery', settings, 1).meetsMinimumOrder).toBe(true);
  });

  it('with no minimum configured, every order meets it', () => {
    expect(computeCartTotals(0, 'shop_pickup', baseSettings, 0).meetsMinimumOrder).toBe(true);
  });
});
