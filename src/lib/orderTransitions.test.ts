import { describe, expect, it } from 'vitest';
import { allowedNextStatuses, canTransition, ORDER_FLOW_DESCRIPTION } from '@/lib/orderTransitions';

describe('allowedNextStatuses', () => {
  it('follows the strict lifecycle for delivery orders', () => {
    expect(allowedNextStatuses('pending', 'home_delivery')).toEqual(['confirmed', 'cancelled']);
    expect(allowedNextStatuses('confirmed', 'home_delivery')).toEqual(['processing', 'cancelled']);
    expect(allowedNextStatuses('processing', 'home_delivery')).toEqual(['out_for_delivery', 'cancelled']);
    expect(allowedNextStatuses('out_for_delivery', 'home_delivery')).toEqual(['delivered', 'cancelled']);
    expect(allowedNextStatuses('delivered', 'home_delivery')).toEqual([]);
    expect(allowedNextStatuses('cancelled', 'home_delivery')).toEqual([]);
  });

  it('routes pickup orders through ready_for_pickup', () => {
    expect(allowedNextStatuses('processing', 'shop_pickup')).toEqual(['ready_for_pickup', 'cancelled']);
    expect(allowedNextStatuses('ready_for_pickup', 'shop_pickup')).toEqual(['delivered', 'cancelled']);
  });

  it('never allows an order to skip confirmation', () => {
    expect(allowedNextStatuses('pending', 'home_delivery')).not.toContain('delivered');
    expect(allowedNextStatuses('pending', 'home_delivery')).not.toContain('processing');
    expect(allowedNextStatuses('confirmed', 'home_delivery')).not.toContain('delivered');
  });
});

describe('canTransition', () => {
  it('allows same-status saves (payment edits)', () => {
    expect(canTransition('delivered', 'delivered', 'home_delivery')).toBe(true);
    expect(canTransition('pending', 'pending', 'home_delivery')).toBe(true);
  });

  it('rejects illegal jumps and terminal-state exits', () => {
    expect(canTransition('pending', 'delivered', 'home_delivery')).toBe(false);
    expect(canTransition('pending', 'out_for_delivery', 'home_delivery')).toBe(false);
    expect(canTransition('delivered', 'cancelled', 'home_delivery')).toBe(false);
    expect(canTransition('cancelled', 'confirmed', 'home_delivery')).toBe(false);
    expect(canTransition('processing', 'ready_for_pickup', 'home_delivery')).toBe(false);
    expect(canTransition('processing', 'out_for_delivery', 'shop_pickup')).toBe(false);
  });

  it('exports the canonical flow description', () => {
    expect(ORDER_FLOW_DESCRIPTION).toContain('Pending');
    expect(ORDER_FLOW_DESCRIPTION).toContain('Delivered');
  });
});
