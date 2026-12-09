import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import type {
  CustomerLedgerAuditEntry,
  CustomerLedgerEntry,
  DeliveryRecordView,
  DeliveryStatus,
  LedgerPaymentStatus,
  RecurringDeliverySchedule,
} from '@/types/database';

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
    );
  }
  return supabase;
}

function asObject<T = Record<string, unknown>>(value: unknown): T | null {
  if (!value) return null;
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return value as T;
}

function asArray(value: unknown): Record<string, unknown>[] {
  if (!value) return [];
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [value as Record<string, unknown>];
}

function formatAddressSnapshot(snapshot: Record<string, unknown> | null): string | null {
  if (!snapshot) return null;
  const line1 = String(snapshot.address_line1 ?? '').trim();
  if (!line1) return null;
  const landmark = snapshot.landmark ? ` (${String(snapshot.landmark)})` : '';
  const city = String(snapshot.city ?? 'Pune');
  const pincode = String(snapshot.pincode ?? '');
  return `${line1}${landmark}, ${city} - ${pincode}`;
}

function formatSavedAddress(snapshot: Record<string, unknown> | null): string | null {
  if (!snapshot) return null;
  const label = String(snapshot.label ?? 'Saved address');
  const line1 = String(snapshot.address_line1 ?? '').trim();
  if (!line1) return null;
  const city = String(snapshot.city ?? 'Pune');
  const pincode = String(snapshot.pincode ?? '');
  return `[${label}] ${line1}, ${city} - ${pincode}`;
}

/* ============================================================================
 * DELIVERY RECORDS (Calendar)
 * ============================================================================ */

export async function fetchDeliveryRecordsRange(
  fromIso: string,
  toIso: string
): Promise<DeliveryRecordView[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('delivery_records')
    .select(
      `
      *,
      orders (
        order_number, customer_name, customer_phone, total_inr, fulfillment_method, delivery_address,
        status, fulfillment_method, order_items ( product_name, variant_label, quantity )
      ),
      profiles ( full_name, phone ),
      product_variants ( label, unit_name, products ( name ) ),
      recurring_delivery_schedules ( instructions, addresses ( label, address_line1, city, pincode ) )
    `
    )
    .gte('scheduled_for', fromIso)
    .lte('scheduled_for', toIso)
    .order('scheduled_for', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw new Error(error.message);

  return ((data ?? []) as Record<string, unknown>[]).map((row) => {
    const order = asObject<Record<string, unknown>>(row.orders);
    const profile = asObject<Record<string, unknown>>(row.profiles);
    const variant = asObject<Record<string, unknown>>(row.product_variants);
    const product = asObject<Record<string, unknown>>(variant?.products);
    const recurring = asObject<Record<string, unknown>>(row.recurring_delivery_schedules);
    const recurringAddress = asObject<Record<string, unknown>>(recurring?.addresses);
    const orderItems = asArray(order?.order_items);

    const quantity = row.quantity !== null && row.quantity !== undefined ? Number(row.quantity) : null;
    const productName = (product?.name as string | undefined) ?? null;
    const variantLabel = (variant?.label as string | undefined) ?? null;

    const itemsSummary = order
      ? orderItems.map(
          (it) =>
            `${String(it.product_name)} (${String(it.variant_label)}) × ${Number(it.quantity)}`
        )
      : variant
        ? [`${quantity ?? 1} × ${productName ?? 'Delivery'}${variantLabel ? ` (${variantLabel})` : ''}`]
        : [];

    const addressText =
      formatAddressSnapshot(asObject<Record<string, unknown>>(order?.delivery_address)) ??
      formatSavedAddress(recurringAddress) ??
      (recurring?.instructions ? String(recurring.instructions) : null);

    return {
      id: String(row.id),
      order_id: (row.order_id as string | null) ?? null,
      order_number: (order?.order_number as string | undefined) ?? null,
      order_status: (order?.status as string | undefined) ?? null,
      fulfillment_method: (order?.fulfillment_method as string | undefined) ?? null,
      recurring_schedule_id: (row.recurring_schedule_id as string | null) ?? null,
      customer_id: (row.customer_id as string | null) ?? null,
      customer_name:
        (order?.customer_name as string | undefined) ??
        (profile?.full_name as string | undefined) ??
        'Customer',
      customer_phone:
        (order?.customer_phone as string | undefined) ??
        (profile?.phone as string | undefined) ??
        '',
      address_text: addressText,
      items_summary: itemsSummary,
      total_inr: order?.total_inr !== undefined && order?.total_inr !== null ? Number(order.total_inr) : null,
      product_name: productName,
      variant_label: variantLabel,
      scheduled_for: String(row.scheduled_for),
      slot: (row.slot as string | null) ?? null,
      status: row.status as DeliveryStatus,
      quantity,
      actual_quantity:
        row.actual_quantity !== null && row.actual_quantity !== undefined ? Number(row.actual_quantity) : null,
      driver_name: (row.driver_name as string | null) ?? null,
      delivery_notes: (row.delivery_notes as string | null) ?? null,
      prepared_at: (row.prepared_at as string | null) ?? null,
      out_for_delivery_at: (row.out_for_delivery_at as string | null) ?? null,
      delivered_at: (row.delivered_at as string | null) ?? null,
      created_at: String(row.created_at),
    };
  });
}

export async function adminGenerateDailyDeliveries(
  dateIso: string
): Promise<{ date: string; created: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_generate_daily_deliveries', { p_date: dateIso });
  if (error) throw new Error(error.message);
  const result = (data ?? {}) as Record<string, unknown>;
  return { date: String(result.date ?? dateIso), created: Number(result.created ?? 0) };
}

export async function adminUpdateDeliveryStatus(params: {
  deliveryId: string;
  status: DeliveryStatus;
  driverName?: string;
  actualQuantity?: number | null;
  notes?: string;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc('admin_update_delivery_status', {
    p_delivery_id: params.deliveryId,
    p_status: params.status,
    p_driver_name: params.driverName ?? null,
    p_actual_quantity: params.actualQuantity ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw new Error(error.message);
}

/* ============================================================================
 * RECURRING DELIVERY SCHEDULES
 * ============================================================================ */

export async function fetchRecurringSchedules(): Promise<RecurringDeliverySchedule[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('recurring_delivery_schedules')
    .select(
      `
      *,
      profiles ( full_name, phone ),
      product_variants ( label, unit_name, products ( name ) ),
      addresses ( label, address_line1, city )
    `
    )
    .order('is_active', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) throw new Error(error.message);

  return ((data ?? []) as Record<string, unknown>[]).map((row) => {
    const profile = asObject<Record<string, unknown>>(row.profiles);
    const variant = asObject<Record<string, unknown>>(row.product_variants);
    const product = asObject<Record<string, unknown>>(variant?.products);

    return {
      id: String(row.id),
      customer_id: String(row.customer_id),
      customer_name: (profile?.full_name as string | undefined) ?? 'Customer',
      customer_phone: (profile?.phone as string | undefined) ?? '',
      variant_id: String(row.variant_id),
      product_name: (product?.name as string | undefined) ?? 'Product',
      variant_label: (variant?.label as string | undefined) ?? '',
      unit_name: (variant?.unit_name as string | undefined) ?? 'unit',
      quantity: Number(row.actual_quantity),
      frequency: row.frequency as 'daily' | 'weekly',
      days_of_week: Array.isArray(row.days_of_week)
        ? (row.days_of_week as number[]).map(Number)
        : null,
      slot: (row.slot as string | null) ?? null,
      address_id: (row.address_id as string | null) ?? null,
      instructions: (row.instructions as string | null) ?? null,
      start_date: String(row.start_date),
      end_date: (row.end_date as string | null) ?? null,
      is_active: Boolean(row.is_active),
      created_at: String(row.created_at),
    };
  });
}

export interface RecurringSchedulePayload {
  id?: string;
  customer_id: string;
  variant_id: string;
  quantity: number;
  frequency: 'daily' | 'weekly';
  days_of_week: number[] | null;
  slot: string | null;
  address_id: string | null;
  instructions: string | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
}

export async function upsertRecurringSchedule(payload: RecurringSchedulePayload): Promise<void> {
  const client = requireSupabase();
  const { id, ...rest } = payload;
  const row = {
    ...rest,
    days_of_week: payload.frequency === 'weekly' ? payload.days_of_week : null,
  };

  if (id) {
    const { error } = await client.from('recurring_delivery_schedules').update(row).eq('id', id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from('recurring_delivery_schedules').insert(row);
    if (error) throw new Error(error.message);
  }
}

export async function setRecurringScheduleActive(id: string, isActive: boolean): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('recurring_delivery_schedules')
    .update({ is_active: isActive })
    .eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteRecurringSchedule(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('recurring_delivery_schedules').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/* ============================================================================
 * CUSTOMER LEDGER
 * ============================================================================ */

export interface LedgerQueryOptions {
  customerId?: string | null;
  fromIso: string;
  toIso: string;
  paymentStatus?: LedgerPaymentStatus | 'all';
}

export async function fetchLedgerEntries(
  options: LedgerQueryOptions
): Promise<CustomerLedgerEntry[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  let query = supabase
    .from('customer_ledger_entries')
    .select('*, profiles ( full_name, phone )')
    .gte('delivery_date', options.fromIso)
    .lte('delivery_date', options.toIso)
    .order('delivery_date', { ascending: false })
    .order('created_at', { ascending: false });

  if (options.customerId) query = query.eq('customer_id', options.customerId);
  if (options.paymentStatus && options.paymentStatus !== 'all') {
    query = query.eq('payment_status', options.paymentStatus);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  return ((data ?? []) as Record<string, unknown>[]).map((row) => {
    const profile = asObject<Record<string, unknown>>(row.profiles);
    return {
      id: String(row.id),
      customer_id: String(row.customer_id),
      customer_name: (profile?.full_name as string | undefined) ?? 'Customer',
      customer_phone: (profile?.phone as string | undefined) ?? '',
      entry_date: String(row.delivery_date),
      product_id: (row.product_id as string | null) ?? null,
      variant_id: (row.variant_id as string | null) ?? null,
      description: String(row.description),
      quantity: Number(row.actual_quantity),
      unit: (row.unit_snapshot as string | null) ?? null,
      price_per_unit:
        row.unit_price_snapshot !== null && row.unit_price_snapshot !== undefined
          ? Number(row.unit_price_snapshot)
          : null,
      total_amount: Number(row.total_amount),
      payment_status: row.payment_status as LedgerPaymentStatus,
      amount_paid: Number(row.amount_paid ?? 0),
      source: row.source_type as CustomerLedgerEntry['source'],
      order_id: (row.order_id as string | null) ?? null,
      delivery_record_id: (row.delivery_record_id as string | null) ?? null,
      notes: (row.notes as string | null) ?? null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    };
  });
}

export async function fetchLedgerAuditTrail(
  entryId: string
): Promise<CustomerLedgerAuditEntry[]> {
  const client = requireSupabase();
  const { data, error } = await client
    .from('customer_ledger_audit')
    .select('*')
    .eq('ledger_entry_id', entryId)
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    ledger_entry_id: String(row.ledger_entry_id),
    action: row.action as CustomerLedgerAuditEntry['action'],
    old_values: (row.old_values as Record<string, unknown> | null) ?? null,
    new_values: (row.new_values as Record<string, unknown> | null) ?? null,
    changed_by: (row.changed_by as string | null) ?? null,
    created_at: String(row.created_at),
  }));
}

export interface SaveLedgerEntryParams {
  entryId?: string | null;
  customerId?: string | null;
  entryDate?: string | null;
  variantId?: string | null;
  description?: string | null;
  quantity: number;
  unit?: string | null;
  pricePerUnit?: number | null;
  paymentStatus: LedgerPaymentStatus;
  amountPaid?: number | null;
  notes?: string | null;
}


/** Records a real admin-entered delivery. Stock is checked and deducted atomically in PostgreSQL. */
export async function adminCreateManualDelivery(params: {
  customerId: string;
  variantId: string;
  quantity: number;
  deliveryDate?: string | null;
  notes?: string | null;
}): Promise<{ delivery_id: string; ledger_entry_id: string; total_amount: number }> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_create_manual_delivery', {
    p_customer_id: params.customerId,
    p_variant_id: params.variantId,
    p_quantity: params.quantity,
    p_delivery_date: params.deliveryDate ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw new Error(error.message);
  return data as { delivery_id: string; ledger_entry_id: string; total_amount: number };
}

export async function adminSaveLedgerEntry(params: SaveLedgerEntryParams): Promise<string> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_save_ledger_entry', {
    p_entry_id: params.entryId ?? null,
    p_customer_id: params.customerId ?? null,
    p_entry_date: params.entryDate ?? null,
    p_variant_id: params.variantId ?? null,
    p_description: params.description ?? null,
    p_quantity: params.quantity,
    p_unit: params.unit ?? null,
    p_price_per_unit: params.pricePerUnit ?? null,
    p_payment_status: params.paymentStatus,
    p_amount_paid: params.amountPaid ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw new Error(error.message);
  return String(data);
}

export async function adminDeleteLedgerEntry(entryId: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc('admin_delete_ledger_entry', { p_entry_id: entryId });
  if (error) throw new Error(error.message);
}

export async function adminSetLedgerPayment(
  entryIds: string[],
  paymentStatus: LedgerPaymentStatus
): Promise<number> {
  const client = requireSupabase();
  const { data, error } = await client.rpc('admin_set_ledger_payment', {
    p_entry_ids: entryIds,
    p_payment_status: paymentStatus,
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** Slim customer list for admin dropdowns (id, name, phone). */
export async function fetchCustomerOptions(): Promise<Array<{ id: string; name: string; phone: string }>> {
  if (!isSupabaseConfigured || !supabase) return [];
  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, phone')
    .eq('role', 'customer')
    .order('full_name', { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    name: String(row.full_name || 'Customer'),
    phone: String(row.phone ?? ''),
  }));
}

/** Pending payment totals for the outstanding-dues report (independent of date window). */
export async function fetchLedgerOutstandingAll(): Promise<CustomerLedgerEntry[]> {
  if (!isSupabaseConfigured || !supabase) return [];
  const { data, error } = await supabase
    .from('customer_ledger_entries')
    .select('*, profiles ( full_name, phone )')
    .in('payment_status', ['unpaid', 'partial'])
    .order('delivery_date', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    id: String(row.id),
    customer_id: String(row.customer_id),
    customer_name: (asObject<Record<string, unknown>>(row.profiles)?.full_name as string) ?? 'Customer',
    customer_phone: (asObject<Record<string, unknown>>(row.profiles)?.phone as string) ?? '',
    entry_date: String(row.delivery_date),
    product_id: (row.product_id as string | null) ?? null,
    variant_id: (row.variant_id as string | null) ?? null,
    description: String(row.description),
    quantity: Number(row.actual_quantity),
    unit: (row.unit_snapshot as string | null) ?? null,
    price_per_unit: row.unit_price_snapshot !== null && row.unit_price_snapshot !== undefined ? Number(row.unit_price_snapshot) : null,
    total_amount: Number(row.total_amount),
    payment_status: row.payment_status as LedgerPaymentStatus,
    amount_paid: Number(row.amount_paid ?? 0),
    source: row.source_type as CustomerLedgerEntry['source'],
    order_id: (row.order_id as string | null) ?? null,
    delivery_record_id: (row.delivery_record_id as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));
}
