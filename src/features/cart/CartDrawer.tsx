import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react';
import { useCart } from './CartContext';
import { Button } from '@/components/common/Button';
import { formatInr } from '@/lib/formatters';
import { EDITORIAL_EASE } from '@/components/animations/MotionPrimitives';

export function CartDrawer() {
  const {
    items,
    totalItemsCount,
    subtotalInr,
    taxInr,
    taxPercent,
    hasInvalidItems,
    isDrawerOpen,
    closeDrawer,
    updateQuantity,
    removeItem,
    changeVariant,
  } = useCart();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isDrawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isDrawerOpen, closeDrawer]);

  return (
    <AnimatePresence>
      {isDrawerOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeDrawer}
            className="fixed inset-0 z-[70] bg-charcoal/50 backdrop-blur-xs"
            aria-hidden="true"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: '0%' }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.38, ease: EDITORIAL_EASE }}
            aria-label="Shopping Cart Drawer"
            className="fixed top-0 right-0 bottom-0 z-[80] flex w-full max-w-md flex-col bg-ivory shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-charcoal/10 bg-cream px-6 py-5">
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="h-5 w-5 text-forest" />
                <h2 className="font-serif text-2xl font-medium text-charcoal">Your Dairy Cart</h2>
                <span className="rounded-full bg-forest px-2.5 py-0.5 text-[11px] font-semibold text-ivory">
                  {totalItemsCount}
                </span>
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Close cart drawer"
                className="rounded-full p-2 text-charcoal-muted hover:bg-ivory hover:text-charcoal cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {items.length === 0 ? (
                <div className="py-16 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-forest/8 text-forest">
                    <ShoppingBag className="h-6 w-6" />
                  </div>
                  <p className="mt-4 font-serif text-2xl text-charcoal">Your cart is empty</p>
                  <p className="mt-2 text-xs text-charcoal-muted max-w-xs mx-auto">
                    Browse our fresh Pune dairy collection, choose a pack size, and add items directly to your cart.
                  </p>
                  <div className="mt-6">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        closeDrawer();
                        navigate('/products');
                      }}
                    >
                      Explore Products
                    </Button>
                  </div>
                </div>
              ) : (
                items.map((item) => (
                  <div
                    key={item.variantId}
                    className="rounded-2xl border border-charcoal/10 bg-cream p-4 shadow-2xs"
                  >
                    <div className="flex gap-3.5">
                      <Link
                        to={`/products/${item.product.slug}`}
                        onClick={closeDrawer}
                        className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-ivory-warm"
                      >
                        <img
                          src={item.product.resolved_image_url}
                          alt={item.product.name}
                          className="h-full w-full object-cover"
                        />
                      </Link>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={`/products/${item.product.slug}`}
                            onClick={closeDrawer}
                            className="font-serif text-lg font-medium text-charcoal hover:text-forest truncate"
                          >
                            {item.product.name}
                          </Link>
                          <button
                            type="button"
                            onClick={() => void removeItem(item.variantId)}
                            aria-label={`Remove ${item.product.name}`}
                            className="text-charcoal-subtle hover:text-rose-600 cursor-pointer p-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Variant switcher if product has multiple priced variants */}
                        {item.product.variants.length > 1 ? (
                          <select
                            aria-label={`Select variant for ${item.product.name}`}
                            value={item.variantId}
                            onChange={(e) => void changeVariant(item.variantId, e.target.value)}
                            className="mt-1 rounded-lg border border-charcoal/15 bg-ivory px-2 py-1 text-xs font-medium text-charcoal outline-none focus:border-forest"
                          >
                            {item.product.variants.map((v) => (
                              <option
                                key={v.id}
                                value={v.id}
                                disabled={v.price_inr === null || v.stock_quantity <= 0}
                              >
                                {v.label} — {formatInr(v.price_inr)}
                                {v.stock_quantity <= 0 ? ' (Out of stock)' : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-xs text-charcoal-muted">{item.variant.label}</p>
                        )}

                        {item.stockError && (
                          <p className="mt-1 text-[11px] font-medium text-rose-700">
                            {item.stockError}
                          </p>
                        )}

                        <div className="mt-3 flex items-center justify-between">
                          <div className="inline-flex items-center rounded-full border border-charcoal/15 bg-ivory">
                            <button
                              type="button"
                              onClick={() => void updateQuantity(item.variantId, item.quantity - 1)}
                              aria-label="Decrease quantity"
                              className="p-1.5 text-charcoal hover:text-forest cursor-pointer"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="min-w-[28px] text-center text-xs font-semibold text-charcoal">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => void updateQuantity(item.variantId, item.quantity + 1)}
                              disabled={item.quantity >= item.variant.stock_quantity}
                              aria-label="Increase quantity"
                              className="p-1.5 text-charcoal hover:text-forest disabled:opacity-35 cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>

                          <span className="text-sm font-semibold text-forest">
                            {formatInr(item.lineTotalInr)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            {items.length > 0 && (
              <div className="border-t border-charcoal/10 bg-cream px-6 py-5 space-y-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-charcoal-muted">Subtotal</span>
                  <span className="font-serif text-2xl font-semibold text-charcoal">
                    {formatInr(subtotalInr)}
                  </span>
                </div>
                {taxPercent > 0 && (
                  <div className="flex items-center justify-between text-xs text-charcoal-muted">
                    <span>Tax ({taxPercent}%)</span>
                    <span>{formatInr(taxInr)}</span>
                  </div>
                )}
                <p className="text-[11px] text-charcoal-subtle">
                  Delivery charges (if applicable) are calculated during checkout based on Home Delivery or Shop Pickup.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    variant="outline"
                    size="md"
                    onClick={() => {
                      closeDrawer();
                      navigate('/cart');
                    }}
                  >
                    Review Cart
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    disabled={hasInvalidItems}
                    rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
                    onClick={() => {
                      closeDrawer();
                      navigate('/checkout');
                    }}
                  >
                    Checkout
                  </Button>
                </div>
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
