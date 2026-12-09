import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { SectionContainer, SectionHeader } from '@/components/common/SectionContainer';
import { Button } from '@/components/common/Button';
import { Skeleton } from '@/components/common/LoadingStates';
import { ProductCard } from '@/components/products/ProductCard';
import { useStoreCategories, useStoreProducts } from '@/hooks/useCatalog';

export function FeaturedProductsSection() {
  const { data: products = [], isLoading } = useStoreProducts(false);
  const { data: categories = [] } = useStoreCategories(false);
  const [activeTab, setActiveTab] = useState<string>('featured');

  const tabs = useMemo(
    () => [
      { id: 'featured', label: 'Featured Picks' },
      ...categories.map((c) => ({ id: c.slug, label: c.name })),
    ],
    [categories]
  );

  const visibleProducts = useMemo(() => {
    if (activeTab === 'featured') {
      const featured = products.filter((item) => item.is_featured);
      return featured.length > 0 ? featured : products.slice(0, 6);
    }
    return products.filter((item) => item.category_slug === activeTab);
  }, [activeTab, products]);

  return (
    <SectionContainer id="featured-products" tone="warm" spacing="lg">
      <SectionHeader
        eyebrow="01 · Direct Online Store"
        title={
          <>
            Popular <em className="font-normal italic text-forest">Dairy Supply Picks</em>
          </>
        }
        description="Choose your preferred unit size and add directly to your cart. All variant prices and stock levels sync live from our Pune supply desk."
        action={
          <Button
            to="/products"
            variant="outline"
            size="sm"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
          >
            Browse Complete Catalogue
          </Button>
        }
      />

      {/* Category Filter Pills */}
      <div
        role="tablist"
        aria-label="Filter dairy products"
        className="mb-10 flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar"
      >
        {tabs.map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className="relative shrink-0 rounded-full px-5 py-2.5 text-xs font-medium uppercase tracking-[0.14em] transition-colors cursor-pointer"
            >
              {isSelected && (
                <motion.span
                  layoutId="featured-filter-pill"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-forest"
                />
              )}
              <span
                className={
                  isSelected
                    ? 'relative z-10 text-ivory'
                    : 'relative z-10 text-charcoal-muted hover:text-forest'
                }
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((n) => (
            <Skeleton key={n} className="h-[430px] w-full" />
          ))}
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.3 }}
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
          >
            {visibleProducts.map((product, index) => (
              <ProductCard key={product.id} product={product} index={index} />
            ))}
          </motion.div>
        </AnimatePresence>
      )}
    </SectionContainer>
  );
}
