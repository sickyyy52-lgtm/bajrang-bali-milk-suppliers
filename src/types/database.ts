export type UserRole = 'customer' | 'admin';

export type FulfillmentMethod = 'home_delivery' | 'shop_pickup';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'processing'
  | 'ready_for_pickup'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export type PaymentMethod = 'cod' | 'pay_at_pickup' | 'razorpay';

export type PaymentStatus = 'pending' | 'authorized' | 'paid' | 'failed' | 'refunded';

export type InventoryMovementType =
  | 'initial'
  | 'restock'
  | 'adjustment'
  | 'order_reserved'
  | 'order_cancelled'
  | 'recurring_delivery'
  | 'order_delivered'
  | 'manual_delivery';

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CustomerAddress {
  id: string;
  user_id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  address_line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  pincode: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoreCategory {
  id: string;
  slug: string;
  name: string;
  subtitle: string | null;
  description: string | null;
  image_url: string | null;
  sort_order: number;
  is_active: boolean;
  created_at?: string;
}

export interface StoreVariant {
  id: string;
  product_id: string;
  sku: string | null;
  label: string;
  unit_name: string;
  unit_value: number;
  price_inr: number | null;
  compare_at_price_inr: number | null;
  is_default: boolean;
  is_active: boolean;
  sort_order: number;
  /** Customer-facing available stock after active reservations. */
  stock_quantity: number;
  /** Physical stock count maintained by admin inventory. */
  physical_stock_quantity?: number;
  reserved_quantity?: number;
  low_stock_threshold: number;
}

export interface StoreProduct {
  id: string;
  category_id: string | null;
  category_slug: string;
  category_name: string;
  slug: string;
  name: string;
  dairy_source: string;
  short_description: string;
  description: string;
  culinary_notes: string[];
  primary_image_url: string | null;
  gallery_urls: string[];
  resolved_image_url: string;
  is_temporary_image: boolean;
  is_featured: boolean;
  is_active: boolean;
  allow_delivery: boolean;
  allow_pickup: boolean;
  sort_order: number;
  variants: StoreVariant[];
}

export interface DeliveryAddressSnapshot {
  recipient_name: string;
  phone: string;
  address_line1: string;
  address_line2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
}

export type DeliveryStatus =
  | 'scheduled'
  | 'prepared'
  | 'out_for_delivery'
  | 'delivered'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export type LedgerPaymentStatus = 'unpaid' | 'partial' | 'paid';

export type LedgerSource = 'manual' | 'online_order' | 'recurring';

export interface DeliveryRecordView {
  id: string;
  order_id: string | null;
  order_number: string | null;
  order_status: string | null;
  fulfillment_method: string | null;
  recurring_schedule_id: string | null;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  address_text: string | null;
  items_summary: string[];
  total_inr: number | null;
  product_name: string | null;
  variant_label: string | null;
  scheduled_for: string;
  slot: string | null;
  status: DeliveryStatus;
  quantity: number | null;
  actual_quantity: number | null;
  driver_name: string | null;
  delivery_notes: string | null;
  prepared_at: string | null;
  out_for_delivery_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface RecurringDeliverySchedule {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  variant_id: string;
  product_name: string;
  variant_label: string;
  unit_name: string;
  quantity: number;
  frequency: 'daily' | 'weekly';
  days_of_week: number[] | null;
  slot: string | null;
  address_id: string | null;
  instructions: string | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  created_at: string;
}

export interface CustomerLedgerEntry {
  id: string;
  customer_id: string;
  customer_name: string;
  customer_phone: string;
  entry_date: string;
  product_id: string | null;
  variant_id: string | null;
  description: string;
  quantity: number;
  unit: string | null;
  price_per_unit: number | null;
  total_amount: number;
  payment_status: LedgerPaymentStatus;
  amount_paid: number;
  source: LedgerSource;
  order_id: string | null;
  delivery_record_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerLedgerAuditEntry {
  id: string;
  ledger_entry_id: string;
  action: 'insert' | 'update' | 'delete';
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  changed_by: string | null;
  created_at: string;
}

export interface OrderItemRecord {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  product_name: string;
  variant_label: string;
  unit_price_inr: number;
  quantity: number;
  line_total_inr: number;
}

export interface OrderStatusHistoryRecord {
  id: string;
  order_id?: string;
  status: OrderStatus;
  note: string | null;
  changed_by?: string | null;
  created_at: string;
}

export interface PaymentRecord {
  id: string;
  order_id: string;
  provider: string;
  provider_order_id: string | null;
  provider_payment_id: string | null;
  amount_inr: number;
  currency: string;
  status: PaymentStatus;
  verified_at: string | null;
  created_at: string;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  user_id: string | null;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string;
  fulfillment_method: FulfillmentMethod;
  delivery_address: DeliveryAddressSnapshot | null;
  order_notes: string | null;
  subtotal_inr: number;
  delivery_charge_inr: number;
  tax_inr: number;
  total_inr: number;
  preferred_delivery_date: string | null;
  delivery_slot: string | null;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  status: OrderStatus;
  cancellation_reason: string | null;
  placed_at: string;
  updated_at: string;
  items: OrderItemRecord[];
  history: OrderStatusHistoryRecord[];
  payments?: PaymentRecord[];
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  support_phone: string;
  whatsapp_number: string;
  support_email: string;
  store_address: string;
  city: string;
  state: string;
  pincode: string;
  serviceable_pincodes: string[];
  delivery_charge_inr: number;
  free_delivery_threshold_inr: number | null;
  minimum_order_amount_inr: number;
  tax_percent: number;
  operating_days_of_week: number[];
  delivery_slots: string[];
  is_delivery_enabled: boolean;
  is_pickup_enabled: boolean;
  is_cod_enabled: boolean;
  is_pay_at_pickup_enabled: boolean;
  is_razorpay_enabled: boolean;
  razorpay_key_id: string | null;
  order_prefix: string;
  updated_at?: string;
}

export interface InventoryMovementRecord {
  id: string;
  variant_id: string;
  product_name: string;
  variant_label: string;
  movement_type: InventoryMovementType;
  quantity_delta: number;
  previous_quantity: number;
  new_quantity: number;
  reference_order_id: string | null;
  note: string | null;
  created_at: string;
}

export interface PriceHistoryRecord {
  id: string;
  variant_id: string;
  product_name: string;
  variant_label: string;
  old_price_inr: number | null;
  new_price_inr: number | null;
  created_at: string;
}

export interface CustomerSummaryRecord {
  profile: Profile;
  addresses: CustomerAddress[];
  orders: OrderRecord[];
  totalSpentInr: number;
  orderCount: number;
  lastOrderDate: string | null;
}
