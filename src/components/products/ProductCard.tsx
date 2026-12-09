import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, Check, Minus, Plus, ShoppingBag } from 'lucide-react';
import type { StoreProduct } from '@/types/database';
import { useCart } from '@/features/cart/CartContext';
import { PlaceholderAssetBadge } from '@/components/common/PlaceholderAssetBadge';
import { formatInr } from '@/lib/formatters';
import { cn } from '@/lib/utils';
import { EDITORIAL_EASE } from '@/components/animations/MotionPrimitives';

interface ProductCardProps {
  product: StoreProduct;
  featuredLayout?: boolean;
  index?: number;
}

export function ProductCard({ product, featuredLayout = false, index = 0 }: ProductCardProps) {
  const prefersReducedMotion = useReducedMotion();
  const { entries, addToCart, updateQuantity } = useCart();

  const defaultVariant =
    product.variants.find((v) => v.is_default && v.price_inr !== null && v.stock_quantity > 0) ??
    product.variants.find((v) => v.is_default) ??
    product.variants[0] ??
    null;

  const [selectedVariantId, setSelectedVariantId] = useState<string>(defaultVariant?.id ?? '');

  useEffect(() => {
    if (!product.variants.some((v) => v.id === selectedVariantId)) {
      setSelectedVariantId(defaultVariant?.id ?? '');
    }
  }, [defaultVariant, product.variants, selectedVariantId]);

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? defaultVariant;

  const cartEntry = activeVariant
    ? entries.find((e) => e.variantId === activeVariant.id)
    : undefined;

  const hasPrice = activeVariant !== null && activeVariant.price_inr !== null;
  const inStock = activeVariant !== null && activeVariant.stock_quantity > 0;
  const isLowStock =
    activeVariant !== null &&
    activeVariant.stock_quantity > 0 &&
    activeVariant.stock_quantity <= activeVariant.low_stock_threshold;
  const canPurchase = Boolean(product.is_active && activeVariant && hasPrice && inStock);

  return (
    <motion.article
      layout={!prefersReducedMotion}
      initial={prefersReducedMotion ? false : { opacity: 0, y: 20 }}
      whileInView={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.6, delay: Math.min(index * 0.05, 0.25), ease: EDITORIAL_EASE }}
      className={cn(
        'group relative flex flex-col justify-between rounded-3xl border border-charcoal/10 bg-cream p-3.5 sm:p-4 transition-all duration-500 hover:border-forest/35 hover:shadow-[0_24px_54px_-26px_rgba(23,61,50,0.28)]',
        featuredLayout && 'lg:p-5'
      )}
    >
      <div>
        <Link
          to={`/products/${product.slug}`}
          className={cn(
            'relative block overflow-hidden rounded-2xl bg-ivory-warm',
            featuredLayout ? 'aspect-[16/10]' : 'aspect-[4/3]'
          )}
          aria-label={`View ${product.name}`}
        >
          <img
            src={product.resolved_image_url}
            alt={product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.06]"
          />

          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-charcoal/50 via-transparent to-transparent opacity-75" />

          <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-ivory/92 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-forest backdrop-blur-md">
              {product.dairy_source}
            </span>
            {product.is_temporary_image && (
              <PlaceholderAssetBadge label="Temporary Visual" tone="dark" />
            )}
          </div>

          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-[11px] text-ivory/95">
            <span className="font-medium tracking-wide">{product.category_name}</span>
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ivory/90 text-forest transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </Link>

        <div className="px-2 pt-4 pb-2">
          <div className="flex items-start justify-between gap-2">
            <Link to={`/products/${product.slug}`} className="group/title">
              <h3 className="font-serif text-2xl sm:text-[1.6rem] font-medium text-charcoal transition-colors group-hover/title:text-forest">
                {product.name}
              </h3>
            </Link>

            {/* Stock Pill */}
            {activeVariant && (
              <span
                className={cn(
                  'mt-1 shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
                  !hasPrice
                    ? 'bg-stone-100 text-stone-600'
                    : !inStock
                      ? 'bg-rose-50 text-rose-700'
                      : isLowStock
                        ? 'bg-amber-50 text-amber-800'
                        : 'bg-emerald-50 text-emerald-800'
                )}
              >
                {!hasPrice
                  ? 'Unpriced'
                  : !inStock
                    ? 'Out of Stock'
                    : isLowStock
                      ? `${activeVariant.stock_quantity} Left`
                      : 'In Stock'}
              </span>
            )}
          </div>

          <p className="mt-1.5 text-xs sm:text-sm leading-relaxed text-charcoal-muted line-clamp-2">
            {product.short_description}
          </p>

          {/* Variant Selector Pills */}
          {product.variants.length > 0 && (
            <div className="mt-4">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.16em] text-charcoal-subtle mb-1.5">
                Select Pack Size
              </span>
              <div className="flex flex-wrap gap-1.5">
                {product.variants.map((variant) => {
                  const selected = activeVariant?.id === variant.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={cn(
                        'rounded-full px-3 py-1 text-xs font-medium transition-all cursor-pointer border',
                        selected
                          ? 'border-forest bg-forest text-ivory'
                          : 'border-charcoal/15 bg-ivory text-charcoal hover:border-forest/50'
                      )}
                    >
                      {variant.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Price & Add to Cart Bar */}
      <div className="mt-3 border-t border-charcoal/10 px-2 pt-3.5 flex items-center justify-between gap-3">
        <div>
          <span className="block text-[10px] uppercase tracking-[0.15em] text-charcoal-subtle">
            {activeVariant ? activeVariant.label : 'Unit Price'}
          </span>
          <div className="flex items-baseline gap-2">
            <span
              className={cn(
                'font-serif text-xl sm:text-2xl font-semibold',
                hasPrice ? 'text-forest' : 'text-charcoal-muted text-base font-sans font-medium'
              )}
            >
              {activeVariant ? formatInr(activeVariant.price_inr) : 'No Variants'}
            </span>
            {activeVariant?.compare_at_price_inr &&
              activeVariant.price_inr !== null &&
              activeVariant.compare_at_price_inr > activeVariant.price_inr && (
                <span className="text-xs text-charcoal-subtle line-through">
                  {formatInr(activeVariant.compare_at_price_inr)}
                </span>
              )}
          </div>
        </div>

        {/* Cart Action */}
        {cartEntry && activeVariant ? (
          <div className="inline-flex items-center gap-1 rounded-full bg-forest px-2 py-1 text-ivory">
            <button
              type="button"
              onClick={() => void updateQuantity(activeVariant.id, cartEntry.quantity - 1)}
              aria-label="Decrease cart quantity"
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-ivory/15 cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[26px] text-center text-xs font-semibold">
              {cartEntry.quantity}
            </span>
            <button
              type="button"
              onClick={() => void updateQuantity(activeVariant.id, cartEntry.quantity + 1)}
              disabled={cartEntry.quantity >= activeVariant.stock_quantity}
              aria-label="Increase cart quantity"
              className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-ivory/15 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={!canPurchase}
            onClick={() => {
              if (activeVariant) {
                void addToCart(product, activeVariant, 1);
              }
            }}
            className={cn(
              'inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-semibold uppercase tracking-[0.12em] transition-all',
              canPurchase
                ? 'bg-forest text-ivory hover:bg-forest-soft cursor-pointer shadow-xs'
                : 'bg-ivory-deep text-charcoal-subtle cursor-not-allowed'
            )}
          >
            {canPurchase ? (
              <>
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add to Cart</span>
              </>
            ) : !hasPrice ? (
              <span>Await Price</span>
            ) : (
              <>
                <Check className="h-3.5 w-3.5 opacity-50" />
                <span>Unavailable</span>
              </>
            )}
          </button>
        )}
      </div>
    </motion.article>
  );
}
