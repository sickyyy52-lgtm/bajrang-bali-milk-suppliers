import { Link } from 'react-router-dom';
import { ArrowRight, ShoppingBag } from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { PlaceholderAssetBadge } from '@/components/common/PlaceholderAssetBadge';
import { ImageReveal, PageTransition } from '@/components/animations/MotionPrimitives';
import { buffaloMilkVessel } from '@/features/products/imageFallbacks';
import { useStoreProducts } from '@/hooks/useCatalog';
import { BUSINESS_INFO } from '@/lib/constants/business';

export function AboutPage() {
  const { data: products = [] } = useStoreProducts(false);

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="lg" className="pt-12 sm:pt-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7">
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
              About Us · {BUSINESS_INFO.fullLocation}
            </p>
            <h1 className="mt-4 font-serif text-4xl sm:text-5xl lg:text-6xl font-medium leading-[1.05] text-charcoal">
              Dedicated to Pure, Everyday{' '}
              <em className="font-normal italic text-forest">Pune Dairy Supply</em>
            </h1>
            <div className="mt-6 space-y-4 text-base leading-relaxed text-charcoal-muted max-w-2xl">
              <p>
                {BUSINESS_INFO.name} supplies households, sweet makers, and culinary kitchens in
                Pune, Maharashtra with fresh Gir Cow Milk, Gir Cow Ghee, Buffalo Milk, Buffalo Ghee,
                Buttermilk, Malai Paneer, Khoya (Mawa), and Buffalo Curd.
              </p>
              <p>
                Our digital commerce platform lets you browse live variants, verify current stock
                availability, add items to your cart, and schedule doorstep home delivery or direct
                shop pickup with complete order status transparency.
              </p>
            </div>
            <div className="mt-8 flex flex-wrap gap-3.5">
              <Button
                to="/products"
                variant="primary"
                leftIcon={<ShoppingBag className="h-4 w-4" />}
                rightIcon={<ArrowRight className="h-4 w-4" />}
              >
                Shop Dairy Collection
              </Button>
              <Button to="/contact" variant="outline">
                Contact & B2B Desk
              </Button>
            </div>
          </div>

          <div className="lg:col-span-5">
            <ImageReveal
              src={buffaloMilkVessel}
              alt="Fresh milk vessel and brass tumbler"
              className="aspect-[4/4.6] rounded-[2rem]"
            >
              <div className="absolute top-4 left-4">
                <PlaceholderAssetBadge label="Temporary Visual" tone="dark" />
              </div>
            </ImageReveal>
          </div>
        </div>

        <div className="mt-20 border-t border-charcoal/12 pt-14">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-gold-deep">
            Core Supply Lineup
          </p>
          <h2 className="mt-2 font-serif text-3xl sm:text-4xl text-charcoal">
            Available Through Our Online Store
          </h2>
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {products.map((item, idx) => (
              <Link
                key={item.id}
                to={`/products/${item.slug}`}
                className="group rounded-2xl border border-charcoal/10 bg-cream p-5 transition-all hover:border-forest"
              >
                <span className="text-[10px] font-semibold tracking-[0.2em] text-gold-deep">
                  0{idx + 1}
                </span>
                <h3 className="mt-2 font-serif text-xl font-medium text-charcoal group-hover:text-forest">
                  {item.name}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-charcoal-muted line-clamp-2">
                  {item.short_description}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </SectionContainer>
    </PageTransition>
  );
}
