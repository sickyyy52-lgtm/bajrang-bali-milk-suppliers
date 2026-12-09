import type { FulfillmentMethod, OrderStatus } from '@/types/database';

/**
 * Legal order status lifecycle.
 * Mirrors the enforcement inside public.admin_update_order_status() —
 * the database is the final authority; this keeps the admin UI honest.
 */
const BASE_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: [], // resolved per fulfillment method below
  ready_for_pickup: ['delivered', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export function allowedNextStatuses(
  current: OrderStatus,
  fulfillmentMethod: FulfillmentMethod | string | null | undefined
): OrderStatus[] {
  if (current === 'processing') {
    return fulfillmentMethod === 'shop_pickup'
      ? ['ready_for_pickup', 'cancelled']
      : ['out_for_delivery', 'cancelled'];
  }
  return BASE_TRANSITIONS[current] ?? [];
}

export function canTransition(
  current: OrderStatus,
  next: OrderStatus,
  fulfillmentMethod: FulfillmentMethod | string | null | undefined
): boolean {
  if (current === next) return true;
  return allowedNextStatuses(current, fulfillmentMethod).includes(next);
}

export const ORDER_FLOW_DESCRIPTION =
  'Pending → Confirmed → Processing → Ready for Pickup / Out for Delivery → Delivered (Cancelled recorded separately)';
