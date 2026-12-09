import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Minus,
  Plus,
  ShoppingBag,
  Store,
  Truck,
  Zap,
} from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { PageLoader } from '@/components/common/LoadingStates';
import { PlaceholderAssetBadge } from '@/components/common/PlaceholderAssetBadge';
import { ProductCard } from '@/components/products/ProductCard';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { useStoreProductBySlug, useStoreProducts } from '@/hooks/useCatalog';
import { useCart } from '@/features/cart/CartContext';
import { formatInr } from '@/lib/formatters';
import { cn } from '@/lib/utils';

export function ProductDetailPage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { data: product, isLoading } = useStoreProductBySlug(slug);
  const { data: allProducts = [] } = useStoreProducts(false);
  const { addToCart } = useCart();

  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [selectedImageIdx, setSelectedImageIdx] = useState<number>(0);

  useEffect(() => {
    if (!product) return;
    const preferred =
      product.variants.find((v) => v.is_default && v.price_inr !== null && v.stock_quantity > 0) ??
      product.variants.find((v) => v.is_default) ??
      product.variants[0];
    setSelectedVariantId(preferred?.id ?? '');
    setQuantity(1);
    setSelectedImageIdx(0);
  }, [product]);

  const galleryImages = useMemo(() => {
    if (!product) return [];
    const list = [product.resolved_image_url, ...product.gallery_urls].filter(Boolean);
    return Array.from(new Set(list));
  }, [product]);

  if (isLoading) {
    return <PageLoader message="Loading dairy product" />;
  }

  if (!product) {
    return (
      <PageTransition>
        <SectionContainer tone="ivory" spacing="lg" className="pt-24">
          <div className="mx-auto max-w-xl rounded-3xl border border-charcoal/10 bg-cream p-10 text-center">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
              Product Not Found
            </p>
            <h1 className="mt-3 font-serif text-3xl sm:text-4xl text-charcoal">
              This Dairy Item Could Not Be Located
            </h1>
            <p className="mt-3 text-sm text-charcoal-muted">
              Browse our online dairy catalogue to explore available products and variants.
            </p>
            <div className="mt-7">
              <Button to="/products" variant="primary">
                Browse Catalogue
              </Button>
            </div>
          </div>
        </SectionContainer>
      </PageTransition>
    );
  }

  const activeVariant =
    product.variants.find((v) => v.id === selectedVariantId) ?? product.variants[0] ?? null;

  const hasPrice = activeVariant !== null && activeVariant.price_inr !== null;
  const inStock = activeVariant !== null && activeVariant.stock_quantity > 0;
  const canOrder = Boolean(product.is_active && activeVariant && hasPrice && inStock);

  const relatedProducts = allProducts.filter((item) => item.id !== product.id).slice(0, 3);

  const handleAddToCart = async () => {
    if (!activeVariant) return;
    await addToCart(product, activeVariant, quantity, { openDrawer: true });
  };

  const handleBuyNow = async () => {
    if (!activeVariant) return;
    const ok = await addToCart(product, activeVariant, quantity, { openDrawer: false });
    if (ok) {
      navigate('/checkout');
    }
  };

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="md" className="pt-10 sm:pt-14">
        <Link
          to="/products"
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-charcoal-muted hover:text-forest transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Catalogue</span>
        </Link>

        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          {/* Left Gallery */}
          <div className="lg:col-span-6 space-y-4">
            <div className="relative aspect-[4/4.1] overflow-hidden rounded-[2rem] bg-ivory-warm shadow-[0_26px_60px_-30px_rgba(23,61,50,0.35)]">
              <img
                src={galleryImages[selectedImageIdx] ?? product.resolved_image_url}
                alt={product.name}
                className="h-full w-full object-cover"
              />
              <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-ivory/92 px-3.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-forest">
                  {product.dairy_source}
                </span>
                {product.is_temporary_image && selectedImageIdx === 0 && (
                  <PlaceholderAssetBadge
                    label="Temporary Visual · Official Photo Pending"
                    tone="dark"
                  />
                )}
              </div>
            </div>

            {galleryImages.length > 1 && (
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {galleryImages.map((imgUrl, idx) => (
                  <button
                    key={imgUrl}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={cn(
                      'h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-2 transition-all cursor-pointer',
                      selectedImageIdx === idx
                        ? 'border-forest shadow-sm'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    )}
                  >
                    <img src={imgUrl} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Product Details & Variant Purchase Box */}
          <div className="lg:col-span-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
              {product.category_name}
            </p>
            <h1 className="mt-2 font-serif text-4xl sm:text-5xl font-medium text-charcoal">
              {product.name}
            </h1>
            <p className="mt-4 text-base leading-relaxed text-charcoal-muted">
              {product.description || product.short_description}
            </p>

            {/* Variant Selection & Purchase Card */}
            <div className="mt-8 rounded-3xl border border-charcoal/12 bg-cream p-6 shadow-2xs">
              <div className="flex items-baseline justify-between gap-4 border-b border-charcoal/10 pb-4">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-[0.2em] text-charcoal-subtle">
                    Selected Variant Price
                  </span>
                  <div className="mt-1 flex items-baseline gap-2.5">
                    <span className="font-serif text-3xl sm:text-4xl font-semibold text-forest">
                      {activeVariant ? formatInr(activeVariant.price_inr) : 'Unavailable'}
                    </span>
                    {activeVariant?.compare_at_price_inr &&
                      activeVariant.price_inr !== null &&
                      activeVariant.compare_at_price_inr > activeVariant.price_inr && (
                        <span className="text-sm text-charcoal-subtle line-through">
                          {formatInr(activeVariant.compare_at_price_inr)}
                        </span>
                      )}
                  </div>
                </div>

                {activeVariant && (
                  <span
                    className={cn(
                      'rounded-full px-3 py-1 text-xs font-semibold',
                      !hasPrice
                        ? 'bg-stone-100 text-stone-700'
                        : !inStock
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-emerald-50 text-emerald-800'
                    )}
                  >
                    {!hasPrice
                      ? 'Price Pending Admin Setup'
                      : !inStock
                        ? 'Out of Stock'
                        : `${activeVariant.stock_quantity} in stock`}
                  </span>
                )}
              </div>

              {/* Variants Grid */}
              {product.variants.length > 0 && (
                <div className="mt-5">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-charcoal-subtle mb-2.5">
                    Choose Pack / Unit Size
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {product.variants.map((variant) => {
                      const selected = activeVariant?.id === variant.id;
                      const vHasPrice = variant.price_inr !== null;
                      const vInStock = variant.stock_quantity > 0;

                      return (
                        <button
                          key={variant.id}
                          type="button"
                          onClick={() => {
                            setSelectedVariantId(variant.id);
                            setQuantity(1);
                          }}
                          className={cn(
                            'rounded-2xl border p-3 text-left transition-all cursor-pointer',
                            selected
                              ? 'border-forest bg-forest/6 ring-1 ring-forest'
                              : 'border-charcoal/12 bg-ivory hover:border-forest/40'
                          )}
                        >
                          <span className="block text-xs font-semibold text-charcoal">
                            {variant.label}
                          </span>
                          <span className="mt-0.5 block text-xs font-medium text-forest">
                            {formatInr(variant.price_inr)}
                          </span>
                          <span className="mt-1 block text-[10px] text-charcoal-subtle">
                            {!vHasPrice
                              ? 'Unpriced'
                              : vInStock
                                ? `${variant.stock_quantity} avail.`
                                : 'Out of stock'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quantity & Primary Cart Buttons */}
              <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="inline-flex h-12 items-center justify-between rounded-full border border-charcoal/20 bg-ivory px-3 sm:w-36">
                  <button
                    type="button"
                    disabled={!canOrder || quantity <= 1}
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="p-1.5 text-charcoal hover:text-forest disabled:opacity-35 cursor-pointer"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="text-sm font-semibold text-charcoal">{quantity}</span>
                  <button
                    type="button"
                    disabled={
                      !canOrder || !activeVariant || quantity >= activeVariant.stock_quantity
                    }
                    onClick={() =>
                      setQuantity((q) =>
                        activeVariant ? Math.min(activeVariant.stock_quantity, q + 1) : q
                      )
                    }
                    aria-label="Increase quantity"
                    className="p-1.5 text-charcoal hover:text-forest disabled:opacity-35 cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  disabled={!canOrder}
                  onClick={() => void handleAddToCart()}
                  leftIcon={<ShoppingBag className="h-4 w-4" />}
                  className="flex-1"
                >
                  Add to Cart
                </Button>

                <Button
                  variant="gold"
                  size="lg"
                  disabled={!canOrder}
                  onClick={() => void handleBuyNow()}
                  leftIcon={<Zap className="h-4 w-4" />}
                >
                  Buy Now
                </Button>
              </div>
            </div>

            {/* Culinary Applications */}
            {product.culinary_notes.length > 0 && (
              <div className="mt-8">
                <h2 className="font-sans text-[11px] font-semibold uppercase tracking-[0.2em] text-charcoal-subtle">
                  Household & Culinary Applications
                </h2>
                <ul className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {product.culinary_notes.map((note) => (
                    <li
                      key={note}
                      className="flex items-center gap-2 rounded-2xl border border-charcoal/10 bg-cream px-3.5 py-2.5 text-xs font-medium text-charcoal"
                    >
                      <Check className="h-3.5 w-3.5 text-forest shrink-0" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Fulfillment Availability */}
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 pt-6 border-t border-charcoal/12">
              {product.allow_delivery && (
                <div className="flex items-start gap-3">
                  <Truck className="h-4 w-4 text-forest mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-charcoal">Pune Home Delivery</p>
                    <p className="text-xs text-charcoal-muted">Select delivery address at checkout</p>
                  </div>
                </div>
              )}
              {product.allow_pickup && (
                <div className="flex items-start gap-3">
                  <Store className="h-4 w-4 text-forest mt-0.5 shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-charcoal">Direct Shop Pickup</p>
                    <p className="text-xs text-charcoal-muted">Zero delivery fee on counter pickup</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <div className="mt-20 pt-14 border-t border-charcoal/12">
            <h2 className="font-serif text-3xl font-medium text-charcoal mb-8">
              You May Also Need
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {relatedProducts.map((item, idx) => (
                <ProductCard key={item.id} product={item} index={idx} />
              ))}
            </div>
          </div>
        )}
      </SectionContainer>
    </PageTransition>
  );
}
