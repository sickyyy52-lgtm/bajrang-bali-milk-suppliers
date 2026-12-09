import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { SectionContainer, SectionHeader } from '@/components/common/SectionContainer';
import { PlaceholderAssetBadge } from '@/components/common/PlaceholderAssetBadge';
import { useStoreCategories, useStoreProducts } from '@/hooks/useCatalog';
import { resolveCategoryImage } from '@/features/products/imageFallbacks';
import { EDITORIAL_EASE } from '@/components/animations/MotionPrimitives';
import { cn } from '@/lib/utils';

export function CategoriesShowcaseSection() {
  const { data: categories = [] } = useStoreCategories(false);
  const { data: products = [] } = useStoreProducts(false);
  const [activeIndex, setActiveIndex] = useState(0);

  if (categories.length === 0) return null;

  const activeCategory = categories[activeIndex] ?? categories[0];
  const matchingProducts = products.filter((p) => p.category_slug === activeCategory.slug);
  const previewImage = resolveCategoryImage(activeCategory.slug, activeCategory.image_url);
  const isTemporary = !activeCategory.image_url;

  return (
    <SectionContainer id="categories" tone="ivory" spacing="lg">
      <SectionHeader
        eyebrow="02 · Supply Categories"
        title={
          <>
            Shop by <em className="font-normal italic text-forest">Dairy Category</em>
          </>
        }
        description="Navigate directly into daily fresh milks, slow-clarified ghees, fermented staples, and culinary milk solids."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        <div className="lg:col-span-7 border-t border-charcoal/12">
          {categories.map((category, idx) => {
            const isActive = idx === activeIndex;
            const catProducts = products.filter((p) => p.category_slug === category.slug);

            return (
              <div
                key={category.id}
                onMouseEnter={() => setActiveIndex(idx)}
                className={cn(
                  'group border-b border-charcoal/12 transition-colors duration-300',
                  isActive ? 'bg-cream/80' : 'hover:bg-cream/45'
                )}
              >
                <Link
                  to={`/products?category=${category.slug}`}
                  onFocus={() => setActiveIndex(idx)}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 sm:px-6 py-7 sm:py-8"
                >
                  <div className="flex items-start gap-5">
                    <span
                      className={cn(
                        'mt-1 text-xs font-semibold tracking-[0.2em] transition-colors',
                        isActive ? 'text-gold-deep' : 'text-charcoal-subtle'
                      )}
                    >
                      0{idx + 1}
                    </span>
                    <div>
                      <h3
                        className={cn(
                          'font-serif text-2xl sm:text-3xl font-medium transition-colors',
                          isActive ? 'text-forest' : 'text-charcoal group-hover:text-forest'
                        )}
                      >
                        {category.name}
                      </h3>
                      {category.description && (
                        <p className="mt-1.5 text-sm text-charcoal-muted max-w-md">
                          {category.description}
                        </p>
                      )}
                      <div className="mt-3.5 flex flex-wrap items-center gap-2">
                        {catProducts.map((item) => (
                          <span
                            key={item.id}
                            className="rounded-full border border-charcoal/12 bg-ivory px-3 py-1 text-[11px] font-medium text-charcoal"
                          >
                            {item.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-forest opacity-0 group-hover:opacity-100 transition-opacity">
                      Shop
                    </span>
                    <span
                      className={cn(
                        'flex h-11 w-11 items-center justify-center rounded-full border transition-all duration-300',
                        isActive
                          ? 'border-forest bg-forest text-ivory'
                          : 'border-charcoal/15 text-charcoal group-hover:border-forest group-hover:bg-forest group-hover:text-ivory'
                      )}
                    >
                      <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                  </div>
                </Link>
              </div>
            );
          })}
        </div>

        <div className="lg:col-span-5 lg:sticky lg:top-28">
          <div className="overflow-hidden rounded-3xl border border-charcoal/10 bg-cream p-4 shadow-[0_24px_60px_-30px_rgba(23,61,50,0.28)]">
            <div className="relative aspect-[4/4.2] overflow-hidden rounded-2xl bg-ivory-warm">
              <AnimatePresence mode="wait">
                <motion.img
                  key={activeCategory.id}
                  src={previewImage}
                  alt={activeCategory.name}
                  initial={{ opacity: 0, scale: 1.05 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.45, ease: EDITORIAL_EASE }}
                  className="h-full w-full object-cover"
                />
              </AnimatePresence>

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-charcoal/65 via-transparent to-transparent" />

              {isTemporary && (
                <div className="absolute top-3.5 left-3.5">
                  <PlaceholderAssetBadge label="Temporary Visual" tone="dark" />
                </div>
              )}

              <div className="absolute bottom-4 left-4 right-4 text-ivory">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-gold-light">
                  Category 0{activeIndex + 1}
                </p>
                <p className="mt-1 font-serif text-2xl font-medium">{activeCategory.name}</p>
                {activeCategory.subtitle && (
                  <p className="mt-0.5 text-xs text-ivory/80">{activeCategory.subtitle}</p>
                )}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {matchingProducts.map((product) => (
                <Link
                  key={product.id}
                  to={`/products/${product.slug}`}
                  className="flex items-center justify-between rounded-2xl bg-ivory px-4 py-3 text-xs font-medium text-charcoal hover:bg-forest hover:text-ivory transition-colors"
                >
                  <span>{product.name}</span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </SectionContainer>
  );
}
