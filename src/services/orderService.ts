import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import type {
  CustomerAddress,
  CustomerSummaryRecord,
  DeliveryAddressSnapshot,
  FulfillmentMethod,
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  OrderStatusHistoryRecord,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  Profile,
} from '@/types/database';

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
    );
  }
  return supabase;
}

function mapRawOrder(row: Record<string, unknown>): OrderRecord {
  const rawItems = (row.order_items as Record<string, unknown>[] | undefined) ?? [];
  const rawHistory = (row.order_status_history as Record<string, unknown>[] | undefined) ?? [];
  const rawPayments = (row.payments as Record<string, unknown>[] | undefined) ?? [];

  const items: OrderItemRecord[] = rawItems.map((it) => ({
    id: String(it.id),
    order_id: String(it.order_id ?? row.id),
    product_id: (it.product_id as string | null) ?? null,
    variant_id: (it.variant_id as string | null) ?? null,
    product_name: String(it.product_name),
    variant_label: String(it.variant_label),
    unit_price_inr: Number(it.unit_price_inr),
    quantity: Number(it.quantity),
    line_total_inr: Number(it.line_total_inr),
  }));

  const history: OrderStatusHistoryRecord[] = rawHistory
    .map((h) => ({
      id: String(h.id),
      order_id: String(h.order_id ?? row.id),
      status: h.status as OrderStatus,
      note: (h.note as string | null) ?? null,
      changed_by: (h.changed_by as string | null) ?? null,
      created_at: String(h.created_at),
    }))
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  const payments: PaymentRecord[] = rawPayments.map((p) => ({
    id: String(p.id),
    order_id: String(p.order_id ?? row.id),
    provider: String(p.provider),
    provider_order_id: (p.provider_order_id as string | null) ?? null,
    provider_payment_id: (p.provider_payment_id as string | null) ?? null,
    amount_inr: Number(p.amount_inr),
    currency: String(p.currency ?? 'INR'),
    status: p.status as PaymentStatus,
    verified_at: (p.verified_at as string | null) ?? null,
    created_at: String(p.created_at),
  }));

  return {
    id: String(row.id),
    order_number: String(row.order_number),
    user_id: (row.user_id as string | null) ?? null,
    customer_name: String(row.customer_name),
    customer_email: (row.customer_email as string | null) ?? null,
    customer_phone: String(row.customer_phone),
    fulfillment_method: row.fulfillment_method as FulfillmentMethod,
    delivery_address: (row.delivery_address as DeliveryAddressSnapshot | null) ?? null,
    order_notes: (row.order_notes as string | null) ?? null,
    subtotal_inr: Number(row.subtotal_inr),
    delivery_charge_inr: Number(row.delivery_charge_inr),
    tax_inr: Number(row.tax_inr ?? 0),
    total_inr: Number(row.total_inr),
    preferred_delivery_date: (row.preferred_delivery_date as string | null) ?? null,
    delivery_slot: (row.delivery_slot as string | null) ?? null,
    payment_method: row.payment_method as PaymentMethod,
    payment_status: row.payment_status as PaymentStatus,
    status: row.status as OrderStatus,
    cancellation_reason: (row.cancellation_reason as string | null) ?? null,
    placed_at: String(row.placed_at),
    updated_at: String(row.updated_at ?? row.placed_at),
    items,
    history,
    payments,
  };
}

export interface PlaceOrderResponse {
  order_id: string;
  order_number: string;
  subtotal_inr: number;
  tax_inr?: number;
  delivery_charge_inr: number;
  total_inr: number;
  preferred_delivery_date?: string | null;
  delivery_slot?: string | null;
  status: OrderStatus;
  payment_status: PaymentStatus;
}

export async function placeOrderTransaction(params: {
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  fulfillmentMethod: FulfillmentMethod;
  deliveryAddress: DeliveryAddressSnapshot | null;
  orderNotes?: string;
  paymentMethod: PaymentMethod;
  items: { variant_id: string; quantity: number }[];
  preferredDeliveryDate?: string | null;
  deliverySlot?: string | null;
}): Promise<PlaceOrderResponse> {
  const client = requireSupabase();

  const { data, error } = await client.rpc('place_order', {
    p_customer_name: params.customerName,
    p_customer_phone: params.customerPhone,
    p_customer_email: params.customerEmail ?? '',
    p_fulfillment_method: params.fulfillmentMethod,
    p_delivery_address: params.deliveryAddress,
    p_order_notes: params.orderNotes ?? '',
    p_payment_method: params.paymentMethod,
    p_items: params.items,
    p_preferred_delivery_date: params.preferredDeliveryDate ?? null,
    p_delivery_slot: params.deliverySlot ?? null,
  });

  if (error) throw new Error(error.message);
  return data as PlaceOrderResponse;
}

/* ============================================================================
 * RAZORPAY VERIFIED ONLINE PAYMENT GATEWAY FLOW
 * ============================================================================ */

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, callback: (resp: Record<string, unknown>) => void) => void;
    };
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function processVerifiedRazorpayPayment(params: {
  orderId: string;
  customerName: string;
  customerEmail?: string;
  customerPhone: string;
}): Promise<{ verified: boolean }> {
  const client = requireSupabase();

  const scriptLoaded = await loadRazorpayCheckoutScript();
  if (!scriptLoaded || !window.Razorpay) {
    throw new Error('Could not load Razorpay Checkout SDK. Check your internet connection.');
  }

  const { data: createData, error: createError } = await client.functions.invoke(
    'create-razorpay-order',
    { body: { order_id: params.orderId } }
  );

  if (createError || !createData?.razorpay_order_id) {
    throw new Error(
      createData?.error ??
        createError?.message ??
        'Online payment gateway is not yet configured on the server.'
    );
  }

  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay!({
      key: createData.razorpay_key_id,
      amount: createData.amount_paise,
      currency: createData.currency ?? 'INR',
      name: 'Bajrang Bali Milk Suppliers',
      description: `Order ${createData.order_number}`,
      order_id: createData.razorpay_order_id,
      prefill: {
        name: params.customerName,
        email: params.customerEmail ?? '',
        contact: params.customerPhone,
      },
      theme: {
        color: '#173D32',
      },
      modal: {
        ondismiss: () => {
          reject(
            new Error(
              'Payment window was closed before verification. Your order remains saved with Pending payment status.'
            )
          );
        },
      },
      handler: async (response: Record<string, unknown>) => {
        try {
          const { data: verifyData, error: verifyError } = await client.functions.invoke(
            'verify-razorpay-payment',
            {
              body: {
                order_id: params.orderId,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              },
            }
          );

          if (verifyError || !verifyData?.verified) {
            reject(
              new Error(
                verifyData?.error ??
                  verifyError?.message ??
                  'Server-side payment signature verification failed.'
              )
            );
            return;
          }

          resolve({ verified: true });
        } catch (err) {
          reject(err instanceof Error ? err : new Error('Payment verification failed.'));
        }
      },
    });

    rzp.on('payment.failed', (resp: Record<string, unknown>) => {
      const errObj = resp.error as { description?: string } | undefined;
      reject(new Error(errObj?.description ?? 'Payment attempt failed.'));
    });

    rzp.open();
  });
}

/* ============================================================================
 * CUSTOMER ORDERS, TRACKING & ADDRESSES
 * ============================================================================ */

export async function fetchCustomerOrders(userId: string): Promise<OrderRecord[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('orders')
    .select(
      `
      *,
      order_items (*),
      order_status_history (*),
      payments (*)
    `
    )
    .eq('user_id', userId)
    .order('placed_at', { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(mapRawOrder);
}

export async function fetchOrderByNumber(orderNumber: string): Promise<OrderRecord | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data, error } = await supabase
    .from('orders')
    .select(
      `
      *,
      order_items (*),
      order_status_history (*),
      payments (*)
    `
    )
    .eq('order_number', orderNumber)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;
  return mapRawOrder(data as Record<string, unknown>);
}

export async function trackOrderPublic(
  orderNumber: string,
  phone: string
): Promise<OrderRecord | null> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('track_order_public', {
    p_order_number: orderNumber,
    p_phone: phone,
  });

  if (error) throw new Error(error.message);
  if (!data) return null;

  const raw = data as Record<string, unknown>;
  return {
    id: String(raw.id),
    order_number: String(raw.order_number),
    user_id: null,
    customer_name: String(raw.customer_name),
    customer_email: null,
    customer_phone: phone,
    fulfillment_method: raw.fulfillment_method as FulfillmentMethod,
    delivery_address: null,
    order_notes: null,
    subtotal_inr: Number(raw.subtotal_inr),
    delivery_charge_inr: Number(raw.delivery_charge_inr),
    tax_inr: Number(raw.tax_inr ?? 0),
    total_inr: Number(raw.total_inr),
    preferred_delivery_date: null,
    delivery_slot: null,
    payment_method: raw.payment_method as PaymentMethod,
    payment_status: raw.payment_status as PaymentStatus,
    status: raw.status as OrderStatus,
    cancellation_reason: (raw.cancellation_reason as string | null) ?? null,
    placed_at: String(raw.placed_at),
    updated_at: String(raw.placed_at),
    items: ((raw.items as Record<string, unknown>[]) ?? []).map((it) => ({
      id: String(it.id),
      order_id: String(raw.id),
      product_id: null,
      variant_id: null,
      product_name: String(it.product_name),
      variant_label: String(it.variant_label),
      unit_price_inr: Number(it.unit_price_inr),
      quantity: Number(it.quantity),
      line_total_inr: Number(it.line_total_inr),
    })),
    history: ((raw.history as Record<string, unknown>[]) ?? []).map((h) => ({
      id: String(h.id),
      status: h.status as OrderStatus,
      note: (h.note as string | null) ?? null,
      created_at: String(h.created_at),
    })),
  };
}

export async function fetchCustomerAddresses(userId: string): Promise<CustomerAddress[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('addresses')
    .select('*')
    .eq('user_id', userId)
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as CustomerAddress[];
}

export async function upsertCustomerAddress(
  userId: string,
  payload: {
    id?: string;
    label: string;
    recipient_name: string;
    phone: string;
    address_line1: string;
    address_line2?: string | null;
    landmark?: string | null;
    city: string;
    state: string;
    pincode: string;
    is_default: boolean;
  }
): Promise<void> {
  const client = requireSupabase();

  if (payload.id) {
    const { error } = await client
      .from('addresses')
      .update({
        label: payload.label,
        recipient_name: payload.recipient_name,
        phone: payload.phone,
        address_line1: payload.address_line1,
        address_line2: payload.address_line2 || null,
        landmark: payload.landmark || null,
        city: payload.city,
        state: payload.state,
        pincode: payload.pincode,
        is_default: payload.is_default,
      })
      .eq('id', payload.id)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from('addresses').insert({
      user_id: userId,
      label: payload.label,
      recipient_name: payload.recipient_name,
      phone: payload.phone,
      address_line1: payload.address_line1,
      address_line2: payload.address_line2 || null,
      landmark: payload.landmark || null,
      city: payload.city,
      state: payload.state,
      pincode: payload.pincode,
      is_default: payload.is_default,
    });
    if (error) throw new Error(error.message);
  }
}

export async function deleteCustomerAddress(userId: string, addressId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('addresses')
    .delete()
    .eq('id', addressId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

/* ============================================================================
 * ADMIN ORDERS & CUSTOMER MANAGEMENT
 * ============================================================================ */

export async function fetchAllOrdersAdmin(): Promise<OrderRecord[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('orders')
    .select(
      `
      *,
      order_items (*),
      order_status_history (*),
      payments (*)
    `
    )
    .order('placed_at', { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map(mapRawOrder);
}

export async function adminUpdateOrderStatus(params: {
  orderId: string;
  newStatus: OrderStatus;
  note?: string;
  paymentStatus?: PaymentStatus | null;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc('admin_update_order_status', {
    p_order_id: params.orderId,
    p_new_status: params.newStatus,
    p_note: params.note ?? null,
    p_payment_status: params.paymentStatus ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function fetchAllCustomersAdmin(): Promise<CustomerSummaryRecord[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const [profilesRes, addressesRes, ordersRes] = await Promise.all([
    supabase
      .from('profiles')
      .select('*')
      .eq('role', 'customer')
      .order('created_at', { ascending: false }),
    supabase.from('addresses').select('*'),
    supabase
      .from('orders')
      .select('*, order_items (*), order_status_history (*)')
      .order('placed_at', { ascending: false }),
  ]);

  if (profilesRes.error) throw new Error(profilesRes.error.message);
  if (addressesRes.error) throw new Error(addressesRes.error.message);
  if (ordersRes.error) throw new Error(ordersRes.error.message);

  const profiles = (profilesRes.data ?? []) as Profile[];
  const addresses = (addressesRes.data ?? []) as CustomerAddress[];
  const orders = ((ordersRes.data ?? []) as Record<string, unknown>[]).map(mapRawOrder);

  return profiles.map((profile) => {
    const custOrders = orders.filter((o) => o.user_id === profile.id);
    const nonCancelled = custOrders.filter((o) => o.status !== 'cancelled');
    const totalSpentInr = nonCancelled.reduce((sum, o) => sum + o.total_inr, 0);
    return {
      profile,
      addresses: addresses.filter((a) => a.user_id === profile.id),
      orders: custOrders,
      totalSpentInr,
      orderCount: custOrders.length,
      lastOrderDate: custOrders[0]?.placed_at ?? null,
    };
  });
}
