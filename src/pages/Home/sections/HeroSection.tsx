import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, ArrowUpRight, MapPin, PackageSearch } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { PlaceholderAssetBadge } from '@/components/common/PlaceholderAssetBadge';
import { EDITORIAL_EASE, FadeIn, RevealLines } from '@/components/animations/MotionPrimitives';
import { ParallaxVisual } from '@/components/animations/ParallaxVisual';
import { heroDairyEditorial } from '@/features/products/imageFallbacks';
import { BUSINESS_INFO } from '@/lib/constants/business';

const HERO_HIGHLIGHTS = [
  { label: 'Dairy Lines', value: 'Gir Cow & Buffalo' },
  { label: 'Pack Options', value: 'Retail & Bulk Sizes' },
  { label: 'Fulfillment', value: 'Delivery & Pickup' },
  { label: 'Experience', value: 'Direct Cart & Tracking' },
];

export function HeroSection() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <section className="relative overflow-hidden bg-ivory pt-12 sm:pt-16 lg:pt-20 pb-16 sm:pb-20 lg:pb-28">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 right-0 h-[520px] w-[520px] rounded-full bg-sage-light/45 blur-3xl"
      />

      <div className="mx-auto max-w-[1380px] px-5 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
          {/* Left Editorial Column */}
          <div className="lg:col-span-7">
            <FadeIn delay={0.05} y={14}>
              <div className="mb-6 inline-flex items-center gap-2.5 rounded-full border border-forest/15 bg-cream/85 px-4 py-1.5 shadow-2xs">
                <MapPin className="h-3.5 w-3.5 text-gold-deep" aria-hidden="true" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-forest">
                  {BUSINESS_INFO.city}, {BUSINESS_INFO.state} · Direct Dairy Supply
                </span>
              </div>
            </FadeIn>

            <RevealLines
              as="h1"
              delay={0.12}
              stagger={0.1}
              className="font-serif text-[2.85rem] sm:text-6xl lg:text-[4.55rem] xl:text-[5rem] font-medium leading-[1.01] tracking-tight text-charcoal"
              lines={[
                'Pure Dairy,',
                <span key="italic-line">
                  <em className="font-normal italic text-forest">Ordered Fresh</em> for
                </span>,
                'Homes & Kitchens.',
              ]}
            />

            <FadeIn delay={0.38} y={18}>
              <p className="mt-7 max-w-xl text-base sm:text-[17px] leading-relaxed text-charcoal-muted">
                Shop Gir Cow and Buffalo milks, slow-clarified ghees, fresh malai paneer, khoya,
                buffalo curd, and churned buttermilk online. Select your preferred pack variant,
                add to cart, and schedule Pune home delivery or direct shop pickup.
              </p>
            </FadeIn>

            <FadeIn delay={0.48} y={18}>
              <div className="mt-9 flex flex-wrap items-center gap-3.5">
                <Button
                  to="/products"
                  variant="primary"
                  size="lg"
                  rightIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Shop Dairy Catalogue
                </Button>
                <Button
                  to="/track-order"
                  variant="outline"
                  size="lg"
                  leftIcon={
                    <PackageSearch className="h-4 w-4 text-forest group-hover:text-ivory transition-colors" />
                  }
                >
                  Track an Order
                </Button>
              </div>
            </FadeIn>

            <FadeIn delay={0.58} y={16}>
              <dl className="mt-12 sm:mt-14 grid grid-cols-2 sm:grid-cols-4 gap-6 border-t border-charcoal/12 pt-7">
                {HERO_HIGHLIGHTS.map((item) => (
                  <div key={item.label}>
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.2em] text-charcoal-subtle">
                      {item.label}
                    </dt>
                    <dd className="mt-1.5 font-serif text-lg sm:text-xl font-medium text-charcoal">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </FadeIn>
          </div>

          {/* Right Architectural Visual Frame */}
          <div className="lg:col-span-5">
            <motion.div
              initial={
                prefersReducedMotion
                  ? false
                  : { clipPath: 'inset(8% 4% 8% 4% round 2rem)', opacity: 0 }
              }
              animate={
                prefersReducedMotion
                  ? undefined
                  : { clipPath: 'inset(0% 0% 0% 0% round 2rem)', opacity: 1 }
              }
              transition={{ duration: 1.15, delay: 0.18, ease: EDITORIAL_EASE }}
              className="relative"
            >
              <ParallaxVisual
                src={heroDairyEditorial}
                alt="Fresh daily milk poured into clear glass vessel"
                speed={8}
                priority
                className="aspect-[4/5] w-full rounded-[2rem] shadow-[0_32px_70px_-30px_rgba(23,61,50,0.4)]"
              >
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-forest-deep/65 via-transparent to-charcoal/15" />

                <div className="absolute top-4 left-4 right-4 flex justify-between items-start gap-2">
                  <PlaceholderAssetBadge
                    label="Temporary Studio Visual · Photo Pending"
                    tone="dark"
                  />
                </div>

                <div className="absolute bottom-4 left-4 right-4 rounded-2xl border border-ivory/20 bg-forest-deep/80 p-4 sm:p-5 text-ivory backdrop-blur-md">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-light">
                        Daily & Bulk Dairy Supply
                      </p>
                      <p className="mt-1 font-serif text-xl sm:text-2xl font-medium text-ivory">
                        Gir Cow & Buffalo Collection
                      </p>
                      <p className="mt-1 text-xs text-ivory/75">
                        Select pack size · Add to cart · Instant checkout
                      </p>
                    </div>
                    <Link
                      to="/products"
                      aria-label="Browse all dairy products"
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold text-forest-deep transition-transform duration-300 hover:scale-105"
                    >
                      <ArrowUpRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              </ParallaxVisual>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}
