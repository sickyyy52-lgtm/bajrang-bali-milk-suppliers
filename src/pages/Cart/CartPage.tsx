import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { useCart } from '@/features/cart/CartContext';
import { useBusinessSettings } from '@/hooks/useCatalog';
import { formatInr } from '@/lib/formatters';
import type { FulfillmentMethod } from '@/types/database';
import { cn } from '@/lib/utils';

export function CartPage() {
  const navigate = useNavigate();
  const {
    items,
    totalItemsCount,
    subtotalInr,
    taxPercent,
    taxInr,
    hasInvalidItems,
    getDeliveryCharge,
    getGrandTotal,
    updateQuantity,
    removeItem,
    changeVariant,
    clearCart,
  } = useCart();
  const { data: settings } = useBusinessSettings();

  const [previewMethod, setPreviewMethod] = useState<FulfillmentMethod>('home_delivery');
  const deliveryFee = getDeliveryCharge(previewMethod);
  const grandTotal = getGrandTotal(previewMethod);

  if (items.length === 0) {
    return (
      <PageTransition>
        <SectionContainer tone="ivory" spacing="lg" className="pt-16">
          <div className="mx-auto max-w-xl rounded-[2rem] border border-charcoal/10 bg-cream p-10 sm:p-14 text-center shadow-2xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-forest/10 text-forest">
              <ShoppingBag className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
              Shopping Cart
            </p>
            <h1 className="mt-2 font-serif text-3xl sm:text-4xl font-medium text-charcoal">
              Your Dairy Cart is Empty
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-charcoal-muted max-w-md mx-auto">
              Explore our Pune dairy collection, select your preferred unit variants, and add items
              to begin checkout.
            </p>
            <div className="mt-8">
              <Button
                to="/products"
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Shop Dairy Catalogue
              </Button>
            </div>
          </div>
        </SectionContainer>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="md" className="pt-10 sm:pt-14">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-charcoal/12 pb-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
              Review Your Basket
            </p>
            <h1 className="mt-1 font-serif text-3xl sm:text-5xl font-medium text-charcoal">
              Shopping Cart ({totalItemsCount})
            </h1>
          </div>
          <button
            type="button"
            onClick={() => void clearCart()}
            className="text-xs font-semibold uppercase tracking-[0.14em] text-charcoal-subtle hover:text-rose-700 cursor-pointer"
          >
            Clear Entire Cart
          </button>
        </div>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Cart Items Column */}
          <div className="lg:col-span-8 space-y-4">
            {items.map((item) => (
              <div
                key={item.variantId}
                className="rounded-3xl border border-charcoal/10 bg-cream p-4 sm:p-6 flex flex-col sm:flex-row gap-5"
              >
                <Link
                  to={`/products/${item.product.slug}`}
                  className="h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-ivory-warm"
                >
                  <img
                    src={item.product.resolved_image_url}
                    alt={item.product.name}
                    className="h-full w-full object-cover"
                  />
                </Link>

                <div className="flex-1 flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-gold-deep">
                        {item.product.dairy_source} · {item.product.category_name}
                      </span>
                      <Link
                        to={`/products/${item.product.slug}`}
                        className="mt-0.5 block font-serif text-2xl font-medium text-charcoal hover:text-forest"
                      >
                        {item.product.name}
                      </Link>
                    </div>

                    <button
                      type="button"
                      onClick={() => void removeItem(item.variantId)}
                      aria-label={`Remove ${item.product.name}`}
                      className="rounded-full p-2 text-charcoal-subtle hover:bg-ivory hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Variant Switcher & Unit Price */}
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    {item.product.variants.length > 1 ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-charcoal-muted">Size:</span>
                        <select
                          aria-label={`Change variant for ${item.product.name}`}
                          value={item.variantId}
                          onChange={(e) => void changeVariant(item.variantId, e.target.value)}
                          className="rounded-xl border border-charcoal/15 bg-ivory px-3 py-1.5 text-xs font-medium text-charcoal outline-none focus:border-forest"
                        >
                          {item.product.variants.map((v) => (
                            <option
                              key={v.id}
                              value={v.id}
                              disabled={v.price_inr === null || v.stock_quantity <= 0}
                            >
                              {v.label} ({formatInr(v.price_inr)})
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <span className="rounded-full bg-ivory px-3 py-1 text-xs font-medium text-charcoal">
                        {item.variant.label}
                      </span>
                    )}

                    <span className="text-xs text-charcoal-muted">
                      Unit Price: <strong className="text-charcoal">{formatInr(item.unitPriceInr)}</strong>
                    </span>
                  </div>

                  {item.stockError && (
                    <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-rose-700">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.stockError}</span>
                    </div>
                  )}

                  <div className="mt-4 pt-3 border-t border-charcoal/8 flex items-center justify-between">
                    <div className="inline-flex items-center rounded-full border border-charcoal/15 bg-ivory px-1.5 py-1">
                      <button
                        type="button"
                        onClick={() => void updateQuantity(item.variantId, item.quantity - 1)}
                        aria-label="Decrease quantity"
                        className="p-1.5 text-charcoal hover:text-forest cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[34px] text-center text-xs font-semibold text-charcoal">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => void updateQuantity(item.variantId, item.quantity + 1)}
                        disabled={item.quantity >= item.variant.stock_quantity}
                        aria-label="Increase quantity"
                        className="p-1.5 text-charcoal hover:text-forest disabled:opacity-35 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="text-right">
                      <span className="block text-[10px] uppercase tracking-wider text-charcoal-subtle">
                        Line Total
                      </span>
                      <span className="font-serif text-2xl font-semibold text-forest">
                        {formatInr(item.lineTotalInr)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Summary Column */}
          <div className="lg:col-span-4 lg:sticky lg:top-24 rounded-3xl border border-charcoal/12 bg-cream p-6 sm:p-8 shadow-2xs">
            <h2 className="font-serif text-2xl font-medium text-charcoal">Order Summary</h2>

            {/* Fulfillment Estimate Toggle */}
            <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-ivory p-1.5 border border-charcoal/10">
              <button
                type="button"
                onClick={() => setPreviewMethod('home_delivery')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors cursor-pointer',
                  previewMethod === 'home_delivery'
                    ? 'bg-forest text-ivory'
                    : 'text-charcoal-muted hover:text-charcoal'
                )}
              >
                <Truck className="h-3.5 w-3.5" />
                <span>Delivery</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewMethod('shop_pickup')}
                className={cn(
                  'flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors cursor-pointer',
                  previewMethod === 'shop_pickup'
                    ? 'bg-forest text-ivory'
                    : 'text-charcoal-muted hover:text-charcoal'
                )}
              >
                <Store className="h-3.5 w-3.5" />
                <span>Pickup</span>
              </button>
            </div>

            <dl className="mt-6 space-y-3 text-sm border-b border-charcoal/10 pb-5">
              <div className="flex justify-between">
                <dt className="text-charcoal-muted">Items Subtotal</dt>
                <dd className="font-semibold text-charcoal">{formatInr(subtotalInr)}</dd>
              </div>
              {taxPercent > 0 && (
                <div className="flex justify-between">
                  <dt className="text-charcoal-muted">Tax ({taxPercent}%)</dt>
                  <dd className="font-semibold text-charcoal">{formatInr(taxInr)}</dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-charcoal-muted">
                  {previewMethod === 'shop_pickup' ? 'Shop Pickup' : 'Estimated Delivery'}
                </dt>
                <dd className="font-semibold text-charcoal">
                  {deliveryFee === 0 ? 'Free' : formatInr(deliveryFee)}
                </dd>
              </div>
              {previewMethod === 'home_delivery' &&
                settings?.free_delivery_threshold_inr !== null &&
                settings?.free_delivery_threshold_inr !== undefined &&
                subtotalInr < settings.free_delivery_threshold_inr && (
                  <p className="text-xs text-forest">
                    Add {formatInr(settings.free_delivery_threshold_inr - subtotalInr)} more for
                    free Pune home delivery.
                  </p>
                )}
            </dl>

            <div className="mt-5 flex items-baseline justify-between">
              <span className="text-sm font-semibold text-charcoal">Total Payable</span>
              <span className="font-serif text-3xl font-semibold text-forest">
                {formatInr(grandTotal)}
              </span>
            </div>

            {hasInvalidItems && (
              <p className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-800">
                Please resolve unavailable or out-of-stock items in your cart before proceeding.
              </p>
            )}

            <div className="mt-6 space-y-2.5">
              <Button
                type="button"
                variant="primary"
                size="lg"
                fullWidth
                disabled={hasInvalidItems}
                onClick={() => navigate(`/checkout?mode=${previewMethod}`)}
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Proceed to Checkout
              </Button>
              <Button to="/products" variant="ghost" size="sm" fullWidth>
                Continue Shopping
              </Button>
            </div>
          </div>
        </div>
      </SectionContainer>
    </PageTransition>
  );
}
