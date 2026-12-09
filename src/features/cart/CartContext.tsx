import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { useBusinessSettings, useStoreProducts } from '@/hooks/useCatalog';
import { isSupabaseConfigured, supabase } from '@/lib/supabase/client';
import { computeDeliveryCharge, computeTaxInr, round2 } from '@/lib/cartMath';
import type { FulfillmentMethod, StoreProduct, StoreVariant } from '@/types/database';

const GUEST_CART_STORAGE_KEY = 'bbms_guest_cart_v1';
const EMPTY_PRODUCTS: StoreProduct[] = [];

export interface StoredCartEntry {
  variantId: string;
  quantity: number;
}

export interface HydratedCartItem {
  variantId: string;
  quantity: number;
  product: StoreProduct;
  variant: StoreVariant;
  unitPriceInr: number | null;
  lineTotalInr: number;
  isAvailable: boolean;
  stockError: string | null;
}

interface CartContextValue {
  entries: StoredCartEntry[];
  items: HydratedCartItem[];
  totalItemsCount: number;
  subtotalInr: number;
  taxPercent: number;
  taxInr: number;
  hasInvalidItems: boolean;
  isSyncing: boolean;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  getDeliveryCharge: (method: FulfillmentMethod) => number;
  getGrandTotal: (method: FulfillmentMethod) => number;
  addToCart: (
    product: StoreProduct,
    variant: StoreVariant,
    quantity?: number,
    options?: { openDrawer?: boolean }
  ) => Promise<boolean>;
  updateQuantity: (variantId: string, nextQuantity: number) => Promise<void>;
  removeItem: (variantId: string) => Promise<void>;
  changeVariant: (oldVariantId: string, newVariantId: string) => Promise<void>;
  clearCart: () => Promise<void>;
}

const CartContext = createContext<CartContextValue | undefined>(undefined);

function readGuestCart(): StoredCartEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(GUEST_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredCartEntry =>
        typeof item?.variantId === 'string' &&
        typeof item?.quantity === 'number' &&
        item.quantity > 0
    );
  } catch {
    return [];
  }
}

function writeGuestCart(entries: StoredCartEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    if (entries.length === 0) {
      localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    } else {
      localStorage.setItem(GUEST_CART_STORAGE_KEY, JSON.stringify(entries));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function sameCartEntries(a: StoredCartEntry[], b: StoredCartEntry[]): boolean {
  return (
    a.length === b.length &&
    a.every((entry, index) => entry.variantId === b[index]?.variantId && entry.quantity === b[index]?.quantity)
  );
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const { data: products = EMPTY_PRODUCTS } = useStoreProducts(false);
  const { data: settings } = useBusinessSettings();

  const [entries, setEntries] = useState<StoredCartEntry[]>(() => readGuestCart());
  const [cartId, setCartId] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const mergedForUserRef = useRef<string | null>(null);

  // Build quick lookup map for products & variants
  const variantLookup = useMemo(() => {
    const map = new Map<string, { product: StoreProduct; variant: StoreVariant }>();
    for (const product of products) {
      for (const variant of product.variants) {
        map.set(variant.id, { product, variant });
      }
    }
    return map;
  }, [products]);

  // Synchronize & merge guest cart into Supabase when customer logs in
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    if (!isAuthenticated || !user) {
      setCartId(null);
      mergedForUserRef.current = null;
      const guestEntries = readGuestCart();
      setEntries((current) =>
        sameCartEntries(current, guestEntries) ? current : guestEntries
      );
      return;
    }

    if (mergedForUserRef.current === user.id) return;
    mergedForUserRef.current = user.id;

    let cancelled = false;

    const syncUserCart = async () => {
      if (!supabase) return;
      setIsSyncing(true);
      try {
        // 1. Ensure user's `carts` row exists
        const { data: existingCart } = await supabase
          .from('carts')
          .select('id')
          .eq('user_id', user.id)
          .maybeSingle();

        let activeCartId = existingCart?.id as string | undefined;

        if (!activeCartId) {
          const { data: createdCart, error: createErr } = await supabase
            .from('carts')
            .insert({ user_id: user.id })
            .select('id')
            .single();
          if (createErr) throw createErr;
          activeCartId = createdCart.id as string;
        }

        if (cancelled) return;
        setCartId(activeCartId);

        // 2. Fetch existing DB cart items
        const { data: dbRows } = await supabase
          .from('cart_items')
          .select('variant_id, quantity')
          .eq('cart_id', activeCartId);

        const mergedMap = new Map<string, number>();
        for (const row of dbRows ?? []) {
          mergedMap.set(String(row.variant_id), Number(row.quantity));
        }

        // 3. Merge any guest cart items safely (capping against live stock if known)
        const guestItems = readGuestCart();
        if (guestItems.length > 0) {
          for (const g of guestItems) {
            const found = variantLookup.get(g.variantId);
            const prev = mergedMap.get(g.variantId) ?? 0;
            const maxAllowed = found ? found.variant.stock_quantity : prev + g.quantity;
            const combined = Math.min(prev + g.quantity, Math.max(maxAllowed, 0));
            if (combined > 0) {
              mergedMap.set(g.variantId, combined);
            }
          }

          // Upsert merged items to DB and clear local guest storage
          const upsertPayload = Array.from(mergedMap.entries()).map(([variant_id, quantity]) => ({
            cart_id: activeCartId!,
            variant_id,
            quantity,
          }));

          if (upsertPayload.length > 0) {
            await supabase
              .from('cart_items')
              .upsert(upsertPayload, { onConflict: 'cart_id,variant_id' });
          }

          writeGuestCart([]);
        }

        if (!cancelled) {
          setEntries(
            Array.from(mergedMap.entries()).map(([variantId, quantity]) => ({
              variantId,
              quantity,
            }))
          );
        }
      } catch {
        // Keep in-memory state resilient
      } finally {
        if (!cancelled) setIsSyncing(false);
      }
    };

    void syncUserCart();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user, variantLookup]);

  const persistEntries = useCallback(
    async (next: StoredCartEntry[]) => {
      setEntries(next);

      if (!isAuthenticated || !user || !isSupabaseConfigured || !supabase || !cartId) {
        writeGuestCart(next);
        return;
      }

      // Sync diff with Supabase cart_items
      await supabase.from('cart_items').delete().eq('cart_id', cartId);
      if (next.length > 0) {
        await supabase.from('cart_items').insert(
          next.map((e) => ({
            cart_id: cartId,
            variant_id: e.variantId,
            quantity: e.quantity,
          }))
        );
      }
    },
    [cartId, isAuthenticated, user]
  );

  const items: HydratedCartItem[] = useMemo(() => {
    const list: HydratedCartItem[] = [];
    for (const entry of entries) {
      const found = variantLookup.get(entry.variantId);
      if (!found) continue;

      const { product, variant } = found;
      const unitPrice = variant.price_inr;
      const hasPrice = unitPrice !== null && unitPrice >= 0;
      const inStock =
        product.is_active && variant.is_active && variant.stock_quantity >= entry.quantity;

      let stockError: string | null = null;
      if (!product.is_active || !variant.is_active) {
        stockError = 'This variant is no longer active.';
      } else if (!hasPrice) {
        stockError = 'Price has not been configured by administration yet.';
      } else if (variant.stock_quantity === 0) {
        stockError = 'Currently out of stock.';
      } else if (variant.stock_quantity < entry.quantity) {
        stockError = `Only ${variant.stock_quantity} left in stock.`;
      }

      list.push({
        variantId: entry.variantId,
        quantity: entry.quantity,
        product,
        variant,
        unitPriceInr: unitPrice,
        lineTotalInr: hasPrice ? Number((unitPrice * entry.quantity).toFixed(2)) : 0,
        isAvailable: hasPrice && inStock,
        stockError,
      });
    }
    return list;
  }, [entries, variantLookup]);

  const totalItemsCount = useMemo(
    () => items.reduce((acc, item) => acc + item.quantity, 0),
    [items]
  );

  const subtotalInr = useMemo(
    () => Number(items.reduce((acc, item) => acc + item.lineTotalInr, 0).toFixed(2)),
    [items]
  );

  const hasInvalidItems = useMemo(() => items.some((i) => !i.isAvailable), [items]);

  const taxPercent = settings?.tax_percent ?? 0;
  const taxInr = useMemo(() => computeTaxInr(subtotalInr, taxPercent), [subtotalInr, taxPercent]);

  const getDeliveryCharge = useCallback(
    (method: FulfillmentMethod): number =>
      computeDeliveryCharge(subtotalInr, method, settings, items.length),
    [items.length, settings, subtotalInr]
  );

  const getGrandTotal = useCallback(
    (method: FulfillmentMethod): number =>
      round2(subtotalInr + computeTaxInr(subtotalInr, taxPercent) + getDeliveryCharge(method)),
    [getDeliveryCharge, subtotalInr, taxPercent]
  );

  const addToCart = useCallback(
    async (
      product: StoreProduct,
      variant: StoreVariant,
      quantity = 1,
      options?: { openDrawer?: boolean }
    ): Promise<boolean> => {
      if (!product.is_active || !variant.is_active) {
        toast.error(`${product.name} (${variant.label}) is currently unavailable.`);
        return false;
      }

      if (variant.price_inr === null) {
        toast.error(
          `Price for ${product.name} (${variant.label}) has not been published by admin yet.`
        );
        return false;
      }

      if (variant.stock_quantity <= 0) {
        toast.error(`${product.name} (${variant.label}) is currently out of stock.`);
        return false;
      }

      const existing = entries.find((e) => e.variantId === variant.id);
      const nextQty = (existing?.quantity ?? 0) + quantity;

      if (nextQty > variant.stock_quantity) {
        toast.error(
          `Only ${variant.stock_quantity} unit(s) of ${product.name} (${variant.label}) available in stock.`
        );
        return false;
      }

      const nextEntries = existing
        ? entries.map((e) => (e.variantId === variant.id ? { ...e, quantity: nextQty } : e))
        : [...entries, { variantId: variant.id, quantity }];

      await persistEntries(nextEntries);
      toast.success(`Added ${product.name} (${variant.label}) to cart.`);
      if (options?.openDrawer !== false) {
        setIsDrawerOpen(true);
      }
      return true;
    },
    [entries, persistEntries]
  );

  const updateQuantity = useCallback(
    async (variantId: string, nextQuantity: number) => {
      if (nextQuantity <= 0) {
        await persistEntries(entries.filter((e) => e.variantId !== variantId));
        return;
      }

      const found = variantLookup.get(variantId);
      if (found && nextQuantity > found.variant.stock_quantity) {
        toast.error(
          `Maximum available stock for ${found.product.name} (${found.variant.label}) is ${found.variant.stock_quantity}.`
        );
        return;
      }

      await persistEntries(
        entries.map((e) => (e.variantId === variantId ? { ...e, quantity: nextQuantity } : e))
      );
    },
    [entries, persistEntries, variantLookup]
  );

  const removeItem = useCallback(
    async (variantId: string) => {
      await persistEntries(entries.filter((e) => e.variantId !== variantId));
    },
    [entries, persistEntries]
  );

  const changeVariant = useCallback(
    async (oldVariantId: string, newVariantId: string) => {
      if (oldVariantId === newVariantId) return;

      const target = variantLookup.get(newVariantId);
      if (!target) return;

      if (target.variant.price_inr === null) {
        toast.error(`Price for ${target.variant.label} is not configured yet.`);
        return;
      }

      if (target.variant.stock_quantity <= 0) {
        toast.error(`${target.variant.label} is out of stock.`);
        return;
      }

      const oldEntry = entries.find((e) => e.variantId === oldVariantId);
      if (!oldEntry) return;

      const existingTarget = entries.find((e) => e.variantId === newVariantId);
      const mergedQty = Math.min(
        (existingTarget?.quantity ?? 0) + oldEntry.quantity,
        target.variant.stock_quantity
      );

      const filtered = entries.filter(
        (e) => e.variantId !== oldVariantId && e.variantId !== newVariantId
      );
      await persistEntries([...filtered, { variantId: newVariantId, quantity: mergedQty }]);
      toast.success(`Switched variant to ${target.variant.label}.`);
    },
    [entries, persistEntries, variantLookup]
  );

  const clearCart = useCallback(async () => {
    await persistEntries([]);
  }, [persistEntries]);

  const openDrawer = useCallback(() => setIsDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setIsDrawerOpen(false), []);

  return (
    <CartContext.Provider
      value={{
        entries,
        items,
        totalItemsCount,
        subtotalInr,
        taxPercent,
        taxInr,
        hasInvalidItems,
        isSyncing,
        isDrawerOpen,
        openDrawer,
        closeDrawer,
        getDeliveryCharge,
        getGrandTotal,
        addToCart,
        updateQuantity,
        removeItem,
        changeVariant,
        clearCart,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
