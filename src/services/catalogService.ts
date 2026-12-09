import { supabase, isSupabaseConfigured } from '@/lib/supabase/client';
import {
  resolveProductImage,
  UNCONFIGURED_CATEGORIES_PREVIEW,
  UNCONFIGURED_PRODUCTS_PREVIEW,
} from '@/features/products/imageFallbacks';
import { BUSINESS_INFO } from '@/lib/constants/business';
import type {
  BusinessSettings,
  InventoryMovementRecord,
  InventoryMovementType,
  PriceHistoryRecord,
  StoreCategory,
  StoreProduct,
  StoreVariant,
} from '@/types/database';

function requireSupabase() {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
    );
  }
  return supabase;
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  id: 1,
  business_name: BUSINESS_INFO.name,
  support_phone: BUSINESS_INFO.whatsappDisplay,
  whatsapp_number: BUSINESS_INFO.whatsappDigits,
  support_email: '',
  store_address: BUSINESS_INFO.fullLocation,
  city: BUSINESS_INFO.city,
  state: BUSINESS_INFO.state,
  pincode: '',
  serviceable_pincodes: [],
  delivery_charge_inr: 0,
  free_delivery_threshold_inr: null,
  minimum_order_amount_inr: 0,
  tax_percent: 0,
  operating_days_of_week: [1, 2, 3, 4, 5, 6, 7],
  delivery_slots: ['Morning (6 AM – 9 AM)', 'Evening (5 PM – 8 PM)'],
  is_delivery_enabled: true,
  is_pickup_enabled: true,
  is_cod_enabled: true,
  is_pay_at_pickup_enabled: true,
  is_razorpay_enabled: false,
  razorpay_key_id: null,
  order_prefix: 'BBMS',
};

interface RawInventoryRow {
  stock_quantity: number;
  reserved_quantity?: number;
  low_stock_threshold: number;
}

interface RawVariantRow {
  id: string;
  product_id: string;
  sku: string | null;
  label: string;
  unit_name: string;
  unit_value: number | string;
  price_inr: number | string | null;
  compare_at_price_inr: number | string | null;
  is_default: boolean;
  is_active: boolean;
  sort_order: number;
  inventory?: RawInventoryRow | RawInventoryRow[] | null;
}

interface RawProductRow {
  id: string;
  category_id: string | null;
  slug: string;
  name: string;
  dairy_source: string;
  short_description: string;
  description: string;
  culinary_notes: string[] | null;
  primary_image_url: string | null;
  gallery_urls: string[] | null;
  is_featured: boolean;
  is_active: boolean;
  allow_delivery: boolean;
  allow_pickup: boolean;
  sort_order: number;
  categories?: { id: string; slug: string; name: string } | { id: string; slug: string; name: string }[] | null;
  product_variants?: RawVariantRow[] | null;
}

function mapRawVariant(v: RawVariantRow): StoreVariant {
  const inv = Array.isArray(v.inventory) ? v.inventory[0] : v.inventory;
  return {
    id: v.id,
    product_id: v.product_id,
    sku: v.sku,
    label: v.label,
    unit_name: v.unit_name,
    unit_value: Number(v.unit_value ?? 1),
    price_inr: v.price_inr !== null && v.price_inr !== undefined ? Number(v.price_inr) : null,
    compare_at_price_inr:
      v.compare_at_price_inr !== null && v.compare_at_price_inr !== undefined
        ? Number(v.compare_at_price_inr)
        : null,
    is_default: Boolean(v.is_default),
    is_active: Boolean(v.is_active),
    sort_order: Number(v.sort_order ?? 0),
    stock_quantity: Math.max(0, Number(inv?.stock_quantity ?? 0) - Number(inv?.reserved_quantity ?? 0)),
    physical_stock_quantity: Number(inv?.stock_quantity ?? 0),
    reserved_quantity: Number(inv?.reserved_quantity ?? 0),
    low_stock_threshold: Number(inv?.low_stock_threshold ?? 10),
  };
}

function mapRawProduct(row: RawProductRow, includeInactiveVariants = false): StoreProduct {
  const cat = Array.isArray(row.categories) ? row.categories[0] : row.categories;
  const categorySlug = cat?.slug ?? 'dairy';
  const categoryName = cat?.name ?? 'Dairy';

  const resolvedImg = resolveProductImage(row.slug, row.primary_image_url, categorySlug);

  const variants = (row.product_variants ?? [])
    .map(mapRawVariant)
    .filter((v) => (includeInactiveVariants ? true : v.is_active))
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    id: row.id,
    category_id: row.category_id,
    category_slug: categorySlug,
    category_name: categoryName,
    slug: row.slug,
    name: row.name,
    dairy_source: row.dairy_source,
    short_description: row.short_description,
    description: row.description,
    culinary_notes: row.culinary_notes ?? [],
    primary_image_url: row.primary_image_url,
    gallery_urls: row.gallery_urls ?? [],
    resolved_image_url: resolvedImg.url,
    is_temporary_image: resolvedImg.isTemporary,
    is_featured: Boolean(row.is_featured),
    is_active: Boolean(row.is_active),
    allow_delivery: Boolean(row.allow_delivery),
    allow_pickup: Boolean(row.allow_pickup),
    sort_order: Number(row.sort_order ?? 0),
    variants,
  };
}

export async function fetchStoreCategories(includeInactive = false): Promise<StoreCategory[]> {
  if (!isSupabaseConfigured || !supabase) {
    if (includeInactive) return [];
    return UNCONFIGURED_CATEGORIES_PREVIEW.filter((c) => c.is_active);
  }

  let query = supabase
    .from('categories')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (!includeInactive) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as StoreCategory[];
}

export async function fetchStoreProducts(includeInactive = false): Promise<StoreProduct[]> {
  if (!isSupabaseConfigured || !supabase) {
    if (includeInactive) return [];
    // Mirror DB behaviour: hidden products and inactive pack sizes are never storefront-visible
    return UNCONFIGURED_PRODUCTS_PREVIEW.filter((p) => p.is_active).map((p) => ({
      ...p,
      variants: p.variants.filter((v) => v.is_active),
    }));
  }

  let query = supabase
    .from('products')
    .select(
      `
      *,
      categories ( id, slug, name ),
      product_variants (
        *,
        inventory ( stock_quantity, reserved_quantity, low_stock_threshold )
      )
    `
    )
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });

  if (!includeInactive) {
    query = query.eq('is_active', true);
  }

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  return ((data ?? []) as unknown as RawProductRow[]).map((r) =>
    mapRawProduct(r, includeInactive)
  );
}

export async function fetchStoreProductBySlug(slug: string): Promise<StoreProduct | null> {
  if (!isSupabaseConfigured || !supabase) {
    const found = UNCONFIGURED_PRODUCTS_PREVIEW.find((p) => p.slug === slug && p.is_active);
    if (!found) return null;
    return { ...found, variants: found.variants.filter((v) => v.is_active) };
  }

  const { data, error } = await supabase
    .from('products')
    .select(
      `
      *,
      categories ( id, slug, name ),
      product_variants (
        *,
        inventory ( stock_quantity, reserved_quantity, low_stock_threshold )
      )
    `
    )
    .eq('slug', slug)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) return null;

  return mapRawProduct(data as unknown as RawProductRow, false);
}

export async function fetchBusinessSettings(): Promise<BusinessSettings> {
  if (!isSupabaseConfigured || !supabase) {
    return DEFAULT_BUSINESS_SETTINGS;
  }

  const { data, error } = await supabase
    .from('business_settings')
    .select('*')
    .eq('id', 1)
    .maybeSingle();

  if (error || !data) return DEFAULT_BUSINESS_SETTINGS;

  const operatingDays = Array.isArray(data.operating_days_of_week)
    ? (data.operating_days_of_week as number[]).map((d) => Number(d)).filter((d) => d >= 1 && d <= 7)
    : DEFAULT_BUSINESS_SETTINGS.operating_days_of_week;
  const deliverySlots = Array.isArray(data.delivery_slots)
    ? (data.delivery_slots as string[]).map((slot) => String(slot)).filter(Boolean)
    : DEFAULT_BUSINESS_SETTINGS.delivery_slots;
  const serviceablePincodes = Array.isArray(data.serviceable_pincodes)
    ? (data.serviceable_pincodes as unknown[]).map((p) => String(p)).filter((p) => /^[1-9][0-9]{5}$/.test(p))
    : [];

  return {
    ...DEFAULT_BUSINESS_SETTINGS,
    ...data,
    delivery_charge_inr: Number(data.delivery_charge_inr ?? 0),
    free_delivery_threshold_inr:
      data.free_delivery_threshold_inr !== null && data.free_delivery_threshold_inr !== undefined
        ? Number(data.free_delivery_threshold_inr)
        : null,
    minimum_order_amount_inr: Number(data.minimum_order_amount_inr ?? 0),
    tax_percent: Number(data.tax_percent ?? 0),
    operating_days_of_week: operatingDays,
    delivery_slots: deliverySlots,
    serviceable_pincodes: serviceablePincodes,
  };
}

export async function updateBusinessSettings(
  payload: Partial<Omit<BusinessSettings, 'id' | 'updated_at'>>
): Promise<void> {
  const client = requireSupabase();
  const { error } = await client
    .from('business_settings')
    .upsert({ id: 1, ...payload });
  if (error) throw new Error(error.message);
}

export async function submitContactMessage(payload: {
  full_name: string;
  email?: string;
  phone: string;
  subject: string;
  message: string;
  user_id?: string | null;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('contact_messages').insert({
    full_name: payload.full_name,
    email: payload.email || null,
    phone: payload.phone,
    subject: payload.subject,
    message: payload.message,
    user_id: payload.user_id ?? null,
  });
  if (error) throw new Error(error.message);
}

/* ============================================================================
 * ADMIN CATALOGUE, STORAGE & INVENTORY MUTATIONS
 * ============================================================================ */

export async function uploadProductImage(file: File): Promise<string> {
  const client = requireSupabase();
  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const safeName = file.name
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 40);
  const filePath = `products/${Date.now()}-${safeName}.${ext}`;

  const { error: uploadError } = await client.storage
    .from('product-images')
    .upload(filePath, file, { cacheControl: '3600', upsert: false });

  if (uploadError) throw new Error(uploadError.message);

  const { data } = client.storage.from('product-images').getPublicUrl(filePath);
  return data.publicUrl;
}

export async function upsertCategoryAdmin(payload: {
  id?: string;
  slug: string;
  name: string;
  subtitle?: string | null;
  description?: string | null;
  image_url?: string | null;
  sort_order?: number;
  is_active?: boolean;
}): Promise<void> {
  const client = requireSupabase();
  if (payload.id) {
    const { error } = await client
      .from('categories')
      .update({
        slug: payload.slug,
        name: payload.name,
        subtitle: payload.subtitle ?? null,
        description: payload.description ?? null,
        image_url: payload.image_url ?? null,
        sort_order: payload.sort_order ?? 0,
        is_active: payload.is_active ?? true,
      })
      .eq('id', payload.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await client.from('categories').insert({
      slug: payload.slug,
      name: payload.name,
      subtitle: payload.subtitle ?? null,
      description: payload.description ?? null,
      image_url: payload.image_url ?? null,
      sort_order: payload.sort_order ?? 0,
      is_active: payload.is_active ?? true,
    });
    if (error) throw new Error(error.message);
  }
}

export async function deleteCategoryAdmin(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('categories').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function upsertProductAdmin(payload: {
  id?: string;
  category_id: string | null;
  slug: string;
  name: string;
  dairy_source: string;
  short_description: string;
  description: string;
  culinary_notes: string[];
  primary_image_url: string | null;
  gallery_urls?: string[];
  is_featured: boolean;
  is_active: boolean;
  allow_delivery: boolean;
  allow_pickup: boolean;
  sort_order: number;
}): Promise<string> {
  const client = requireSupabase();

  if (payload.id) {
    const { error } = await client
      .from('products')
      .update({
        category_id: payload.category_id,
        slug: payload.slug,
        name: payload.name,
        dairy_source: payload.dairy_source,
        short_description: payload.short_description,
        description: payload.description,
        culinary_notes: payload.culinary_notes,
        primary_image_url: payload.primary_image_url,
        gallery_urls: payload.gallery_urls ?? [],
        is_featured: payload.is_featured,
        is_active: payload.is_active,
        allow_delivery: payload.allow_delivery,
        allow_pickup: payload.allow_pickup,
        sort_order: payload.sort_order,
      })
      .eq('id', payload.id);

    if (error) throw new Error(error.message);
    return payload.id;
  }

  const { data, error } = await client
    .from('products')
    .insert({
      category_id: payload.category_id,
      slug: payload.slug,
      name: payload.name,
      dairy_source: payload.dairy_source,
      short_description: payload.short_description,
      description: payload.description,
      culinary_notes: payload.culinary_notes,
      primary_image_url: payload.primary_image_url,
      gallery_urls: payload.gallery_urls ?? [],
      is_featured: payload.is_featured,
      is_active: payload.is_active,
      allow_delivery: payload.allow_delivery,
      allow_pickup: payload.allow_pickup,
      sort_order: payload.sort_order,
    })
    .select('id')
    .single();

  if (error) throw new Error(error.message);
  return data.id as string;
}

export async function deleteProductAdmin(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('products').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function upsertVariantAdmin(payload: {
  id?: string;
  product_id: string;
  sku?: string | null;
  label: string;
  unit_name: string;
  unit_value: number;
  price_inr: number | null;
  compare_at_price_inr?: number | null;
  is_default: boolean;
  is_active: boolean;
  sort_order: number;
  initial_stock?: number;
  low_stock_threshold?: number;
}): Promise<string> {
  const client = requireSupabase();

  let variantId = payload.id;

  if (variantId) {
    const { error } = await client
      .from('product_variants')
      .update({
        sku: payload.sku || null,
        label: payload.label,
        unit_name: payload.unit_name,
        unit_value: payload.unit_value,
        price_inr: payload.price_inr,
        compare_at_price_inr: payload.compare_at_price_inr ?? null,
        is_default: payload.is_default,
        is_active: payload.is_active,
        sort_order: payload.sort_order,
      })
      .eq('id', variantId);

    if (error) throw new Error(error.message);
  } else {
    const { data, error } = await client
      .from('product_variants')
      .insert({
        product_id: payload.product_id,
        sku: payload.sku || null,
        label: payload.label,
        unit_name: payload.unit_name,
        unit_value: payload.unit_value,
        price_inr: payload.price_inr,
        compare_at_price_inr: payload.compare_at_price_inr ?? null,
        is_default: payload.is_default,
        is_active: payload.is_active,
        sort_order: payload.sort_order,
      })
      .select('id')
      .single();

    if (error) throw new Error(error.message);
    variantId = data.id as string;
  }

  if (payload.initial_stock !== undefined || payload.low_stock_threshold !== undefined) {
    await adjustVariantInventoryAdmin({
      variantId: variantId!,
      newQuantity: payload.initial_stock ?? 0,
      lowStockThreshold: payload.low_stock_threshold ?? 10,
      movementType: payload.id ? 'adjustment' : 'initial',
      note: payload.id ? 'Updated via variant editor' : 'Initial variant stock',
    });
  }

  return variantId!;
}

export async function deleteVariantAdmin(id: string): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.from('product_variants').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function adjustVariantInventoryAdmin(params: {
  variantId: string;
  newQuantity: number;
  lowStockThreshold?: number;
  movementType?: InventoryMovementType;
  note?: string;
}): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.rpc('admin_adjust_inventory', {
    p_variant_id: params.variantId,
    p_new_quantity: params.newQuantity,
    p_low_stock_threshold: params.lowStockThreshold ?? null,
    p_movement_type: params.movementType ?? 'adjustment',
    p_note: params.note ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function fetchInventoryMovementsAdmin(limit = 60): Promise<InventoryMovementRecord[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('inventory_movements')
    .select(
      `
      *,
      product_variants (
        label,
        products ( name )
      )
    `
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  return (data ?? []).map((row: Record<string, unknown>) => {
    const pv = row.product_variants as
      | { label?: string; products?: { name?: string } | { name?: string }[] }
      | undefined;
    const prod = Array.isArray(pv?.products) ? pv?.products[0] : pv?.products;
    return {
      id: String(row.id),
      variant_id: String(row.variant_id),
      product_name: prod?.name ?? 'Product',
      variant_label: pv?.label ?? 'Variant',
      movement_type: row.movement_type as InventoryMovementType,
      quantity_delta: Number(row.quantity_delta),
      previous_quantity: Number(row.previous_quantity),
      new_quantity: Number(row.new_quantity),
      reference_order_id: (row.reference_order_id as string | null) ?? null,
      note: (row.note as string | null) ?? null,
      created_at: String(row.created_at),
    };
  });
}

export async function fetchPriceHistoryAdmin(limit = 50): Promise<PriceHistoryRecord[]> {
  if (!isSupabaseConfigured || !supabase) return [];

  const { data, error } = await supabase
    .from('price_history')
    .select(
      `
      *,
      product_variants (
        label,
        products ( name )
      )
    `
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message);

  return (data ?? []).map((row: Record<string, unknown>) => {
    const pv = row.product_variants as
      | { label?: string; products?: { name?: string } | { name?: string }[] }
      | undefined;
    const prod = Array.isArray(pv?.products) ? pv?.products[0] : pv?.products;
    return {
      id: String(row.id),
      variant_id: String(row.variant_id),
      product_name: prod?.name ?? 'Product',
      variant_label: pv?.label ?? 'Variant',
      old_price_inr: row.old_price_inr !== null ? Number(row.old_price_inr) : null,
      new_price_inr: row.new_price_inr !== null ? Number(row.new_price_inr) : null,
      created_at: String(row.created_at),
    };
  });
}
