import { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, PackageCheck, ShoppingBag, Store, Truck } from 'lucide-react';
import { SectionContainer, SectionHeader } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';

type FulfillmentModeKey = 'delivery' | 'pickup';

const FULFILLMENT_DETAILS: Record<
  FulfillmentModeKey,
  {
    badge: string;
    title: string;
    subtitle: string;
    points: string[];
    ctaLabel: string;
    ctaTo: string;
  }
> = {
  delivery: {
    badge: 'Doorstep Convenience',
    title: 'Pune Home Delivery',
    subtitle:
      'Add fresh milk, ghees, curd, buttermilk, paneer, and khoya to your online cart and schedule delivery to your Pune address.',
    points: [
      'Save multiple Pune addresses in your customer dashboard for faster checkout.',
      'Transparent delivery fee calculation before you place your order.',
      'Pay via Cash on Delivery or verified online payment (when enabled), with full status tracking.',
    ],
    ctaLabel: 'Shop for Home Delivery',
    ctaTo: '/products',
  },
  pickup: {
    badge: 'Zero Delivery Charge',
    title: 'Direct Shop Pickup',
    subtitle:
      'Order ahead online, reserve live stock immediately, and collect directly from our Pune counter.',
    points: [
      'Select Shop Pickup during checkout with zero delivery fee.',
      'Track live status updates until your order transitions to Ready for Pickup.',
      'Convenient Pay at Pickup or verified online checkout options.',
    ],
    ctaLabel: 'Start a Pickup Order',
    ctaTo: '/products',
  },
};

export function FulfillmentInfoSection() {
  const [selectedMode, setSelectedMode] = useState<FulfillmentModeKey>('delivery');
  const current = FULFILLMENT_DETAILS[selectedMode];

  return (
    <SectionContainer id="fulfillment" tone="ivory" spacing="lg">
      <SectionHeader
        eyebrow="05 · Seamless Digital Ordering"
        title={
          <>
            From Variant Selection to <em className="font-normal italic text-forest">Order Tracking</em>
          </>
        }
        description="Complete your entire dairy purchase online—select pack sizes, review live totals in your cart, choose delivery or pickup, and track every milestone."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-7 rounded-3xl border border-charcoal/10 bg-cream p-6 sm:p-10 flex flex-col justify-between">
          <div>
            <div
              role="tablist"
              aria-label="Fulfillment Options"
              className="inline-flex rounded-full bg-ivory p-1.5 border border-charcoal/10"
            >
              {(
                [
                  { id: 'delivery', label: 'Home Delivery', icon: Truck },
                  { id: 'pickup', label: 'Shop Pickup', icon: Store },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = selectedMode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedMode(tab.id)}
                    className="relative inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] transition-colors cursor-pointer"
                  >
                    {active && (
                      <motion.span
                        layoutId="fulfillment-mode-pill"
                        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                        className="absolute inset-0 rounded-full bg-forest"
                      />
                    )}
                    <Icon
                      className={
                        active
                          ? 'relative z-10 h-3.5 w-3.5 text-gold-light'
                          : 'relative z-10 h-3.5 w-3.5 text-charcoal-muted'
                      }
                    />
                    <span
                      className={
                        active
                          ? 'relative z-10 text-ivory'
                          : 'relative z-10 text-charcoal-muted hover:text-charcoal'
                      }
                    >
                      {tab.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <motion.div
              key={selectedMode}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="mt-8"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-deep">
                {current.badge}
              </p>
              <h3 className="mt-2 font-serif text-3xl sm:text-4xl font-medium text-charcoal">
                {current.title}
              </h3>
              <p className="mt-3 text-sm sm:text-[15px] leading-relaxed text-charcoal-muted max-w-xl">
                {current.subtitle}
              </p>

              <ul className="mt-6 space-y-3.5">
                {current.points.map((point) => (
                  <li key={point} className="flex items-start gap-3 text-sm text-charcoal">
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-forest"
                      aria-hidden="true"
                    />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </motion.div>
          </div>

          <div className="mt-9 pt-6 border-t border-charcoal/10">
            <Button
              to={current.ctaTo}
              variant="primary"
              size="md"
              rightIcon={<ArrowRight className="h-4 w-4" />}
            >
              {current.ctaLabel}
            </Button>
          </div>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="flex-1 rounded-3xl border border-charcoal/10 bg-ivory-warm p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-forest text-ivory">
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-serif text-2xl font-medium text-charcoal">
                Smart Cart & Quick Reorder
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-charcoal-muted">
                Shop as a guest or sign in to synchronize your cart across devices, manage saved
                addresses, and reorder past purchases with one click.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap gap-2.5">
              <Button to="/cart" variant="outline" size="sm">
                Review Cart
              </Button>
              <Button to="/account" variant="ghost" size="sm">
                Customer Dashboard
              </Button>
            </div>
          </div>

          <div className="flex-1 rounded-3xl border border-forest/20 bg-forest text-ivory p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gold text-forest-deep">
                <PackageCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <h3 className="mt-5 font-serif text-2xl font-medium text-ivory">
                Live Order Status & Receipts
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ivory/75">
                Every order generates a unique tracking number, itemized receipt, and timestamped
                fulfillment history from Pending to Delivered.
              </p>
            </div>
            <div className="mt-6">
              <Button
                to="/track-order"
                variant="gold"
                size="sm"
                rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
              >
                Track Existing Order
              </Button>
            </div>
          </div>
        </div>
      </div>
    </SectionContainer>
  );
}
