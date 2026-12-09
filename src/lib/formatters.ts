import type {
  FulfillmentMethod,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '@/types/database';

export function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return 'Price Pending';
  }
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Number(amount) % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; badgeClass: string; stepIndex: number }
> = {
  pending: {
    label: 'Pending',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-300/70',
    stepIndex: 0,
  },
  confirmed: {
    label: 'Confirmed',
    badgeClass: 'bg-sky-100 text-sky-900 border-sky-300/70',
    stepIndex: 1,
  },
  processing: {
    label: 'Processing',
    badgeClass: 'bg-indigo-100 text-indigo-900 border-indigo-300/70',
    stepIndex: 2,
  },
  ready_for_pickup: {
    label: 'Ready for Pickup',
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-300/70',
    stepIndex: 3,
  },
  out_for_delivery: {
    label: 'Out for Delivery',
    badgeClass: 'bg-purple-100 text-purple-900 border-purple-300/70',
    stepIndex: 3,
  },
  delivered: {
    label: 'Delivered',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-300/70',
    stepIndex: 4,
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-300/70',
    stepIndex: -1,
  },
};

export const PAYMENT_STATUS_META: Record<
  PaymentStatus,
  { label: string; badgeClass: string }
> = {
  pending: { label: 'Pending', badgeClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  authorized: { label: 'Authorized', badgeClass: 'bg-sky-50 text-sky-800 border-sky-200' },
  paid: { label: 'Paid', badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  failed: { label: 'Failed', badgeClass: 'bg-rose-50 text-rose-800 border-rose-200' },
  refunded: { label: 'Refunded', badgeClass: 'bg-stone-100 text-stone-700 border-stone-300' },
};

export function formatPaymentMethod(method: PaymentMethod): string {
  switch (method) {
    case 'cod':
      return 'Cash on Delivery';
    case 'pay_at_pickup':
      return 'Pay at Pickup';
    case 'razorpay':
      return 'Online Payment (Razorpay)';
    default:
      return method;
  }
}

export function formatFulfillmentMethod(method: FulfillmentMethod): string {
  return method === 'home_delivery' ? 'Home Delivery' : 'Shop Pickup';
}
