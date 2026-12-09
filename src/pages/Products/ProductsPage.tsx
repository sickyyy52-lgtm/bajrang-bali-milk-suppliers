import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpDown, Filter, Search, X } from 'lucide-react';
import { SectionContainer } from '@/components/common/SectionContainer';
import { Skeleton } from '@/components/common/LoadingStates';
import { ErrorState } from '@/components/common/ErrorStates';
import { ProductCard } from '@/components/products/ProductCard';
import { PageTransition } from '@/components/animations/MotionPrimitives';
import { useStoreCategories, useStoreProducts } from '@/hooks/useCatalog';
import type { StoreProduct } from '@/types/database';

type SortOption = 'featured' | 'name-asc' | 'price-asc' | 'price-desc';

function getLowestProductPrice(product: StoreProduct): number | null {
  const prices = product.variants
    .map((v) => v.price_inr)
    .filter((p): p is number => p !== null);
  return prices.length > 0 ? Math.min(...prices) : null;
}

export function ProductsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: categories = [], isLoading: catLoading, isError: categoriesError, refetch: refetchCategories } = useStoreCategories(false);
  const { data: products = [], isLoading: prodLoading, isError: productsError, refetch: refetchProducts } = useStoreProducts(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [dairySourceFilter, setDairySourceFilter] = useState<string>('all');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [minPrice, setMinPrice] = useState<string>('');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('featured');

  const categoryParam = searchParams.get('category');
  const validCategory = categories.some((c) => c.slug === categoryParam) ? categoryParam : null;

  const handleCategoryChange = (slug: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (slug) {
      next.set('category', slug);
    } else {
      next.delete('category');
    }
    setSearchParams(next, { replace: true });
  };

  const dairySources = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.dairy_source) set.add(p.dairy_source);
    });
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const min = minPrice !== '' ? Number(minPrice) : null;
    const max = maxPrice !== '' ? Number(maxPrice) : null;
    const q = searchQuery.trim().toLowerCase();

    const list = products.filter((product) => {
      if (validCategory && product.category_slug !== validCategory) return false;
      if (dairySourceFilter !== 'all' && product.dairy_source !== dairySourceFilter) return false;

      if (inStockOnly) {
        const anyStock = product.variants.some(
          (v) => v.is_active && v.price_inr !== null && v.stock_quantity > 0
        );
        if (!anyStock) return false;
      }

      const lowest = getLowestProductPrice(product);
      if (min !== null && !Number.isNaN(min)) {
        if (lowest === null || lowest < min) return false;
      }
      if (max !== null && !Number.isNaN(max)) {
        if (lowest === null || lowest > max) return false;
      }

      if (q) {
        const matchesText =
          product.name.toLowerCase().includes(q) ||
          product.dairy_source.toLowerCase().includes(q) ||
          product.short_description.toLowerCase().includes(q) ||
          product.variants.some((v) => v.label.toLowerCase().includes(q));
        if (!matchesText) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'name-asc') return a.name.localeCompare(b.name);
      if (sortBy === 'price-asc') {
        const pa = getLowestProductPrice(a) ?? Number.POSITIVE_INFINITY;
        const pb = getLowestProductPrice(b) ?? Number.POSITIVE_INFINITY;
        return pa - pb;
      }
      if (sortBy === 'price-desc') {
        const pa = getLowestProductPrice(a) ?? -1;
        const pb = getLowestProductPrice(b) ?? -1;
        return pb - pa;
      }
      if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
      return a.sort_order - b.sort_order;
    });
  }, [
    products,
    validCategory,
    dairySourceFilter,
    inStockOnly,
    minPrice,
    maxPrice,
    searchQuery,
    sortBy,
  ]);

  const resetAllFilters = () => {
    setSearchQuery('');
    setDairySourceFilter('all');
    setInStockOnly(false);
    setMinPrice('');
    setMaxPrice('');
    setSortBy('featured');
    handleCategoryChange(null);
  };

  const isLoading = catLoading || prodLoading;

  if (!isLoading && (categoriesError || productsError)) {
    return (
      <PageTransition>
        <SectionContainer tone="ivory" spacing="lg" className="pt-16">
          <ErrorState
            title="Catalogue could not be loaded"
            message="We could not retrieve the live dairy catalogue from the store database. Please retry. If this continues, the Supabase catalogue migrations or public read policies may need attention."
            onRetry={() => { void refetchCategories(); void refetchProducts(); }}
          />
        </SectionContainer>
      </PageTransition>
    );
  }

  return (
    <PageTransition>
      <SectionContainer tone="ivory" spacing="md" className="pt-10 sm:pt-14">
        {/* Header */}
        <div className="border-b border-charcoal/12 pb-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-forest">
            Online Storefront · Pune Dairy Supply
          </p>
          <div className="mt-2.5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <h1 className="font-serif text-4xl sm:text-5xl font-medium leading-[1.05] text-charcoal">
              Browse <em className="font-normal italic text-forest">Supply Catalogue</em>
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-charcoal-muted">
              Select unit sizes across fresh milks, clarified ghees, fermented staples, and dairy
              solids—ready for home delivery or shop pickup.
            </p>
          </div>
        </div>

        {/* Category Quick Pills */}
        <div className="mt-7 flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
          <button
            type="button"
            onClick={() => handleCategoryChange(null)}
            className="relative shrink-0 rounded-full px-4 py-2 text-xs font-medium uppercase tracking-[0.14em] cursor-pointer"
          >
            {validCategory === null && (
              <motion.span
                layoutId="catalog-category-pill"
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                className="absolute inset-0 rounded-full bg-forest"
              />
            )}
            <span
              className={
                validCategory === null
                  ? 'relative z-10 text-ivory'
                  : 'relative z-10 text-charcoal-muted hover:text-charcoal'
              }
            >
              All ({products.length})
            </span>
          </button>

          {categories.map((cat) => {
            const active = validCategory === cat.slug;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleCategoryChange(cat.slug)}
                className="relative shrink-0 rounded-full px-4 py-2 text-xs font-medium uppercase tracking-[0.14em] cursor-pointer"
              >
                {active && (
                  <motion.span
                    layoutId="catalog-category-pill"
                    transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-forest"
                  />
                )}
                <span
                  className={
                    active
                      ? 'relative z-10 text-ivory'
                      : 'relative z-10 text-charcoal-muted hover:text-charcoal'
                  }
                >
                  {cat.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Advanced Filter & Sort Toolbar */}
        <div className="mt-4 mb-9 rounded-2xl border border-charcoal/10 bg-cream p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-center">
          {/* Search */}
          <div className="relative lg:col-span-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-charcoal-subtle" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search milk, ghee, paneer, size..."
              aria-label="Search dairy products"
              className="h-10 w-full rounded-xl border border-charcoal/15 bg-ivory pl-10 pr-8 text-xs text-charcoal outline-none focus:border-forest"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-charcoal-subtle hover:text-charcoal cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Dairy Source */}
          <div className="lg:col-span-2 flex items-center gap-2">
            <Filter className="h-3.5 w-3.5 text-charcoal-subtle shrink-0 hidden xl:block" />
            <select
              aria-label="Filter by dairy source"
              value={dairySourceFilter}
              onChange={(e) => setDairySourceFilter(e.target.value)}
              className="h-10 w-full rounded-xl border border-charcoal/15 bg-ivory px-3 text-xs text-charcoal outline-none focus:border-forest"
            >
              <option value="all">All Sources</option>
              {dairySources.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>
          </div>

          {/* Price Range */}
          <div className="lg:col-span-3 flex items-center gap-2">
            <input
              type="number"
              min="0"
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="Min ₹"
              aria-label="Minimum price in INR"
              className="h-10 w-1/2 rounded-xl border border-charcoal/15 bg-ivory px-3 text-xs text-charcoal outline-none focus:border-forest"
            />
            <input
              type="number"
              min="0"
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Max ₹"
              aria-label="Maximum price in INR"
              className="h-10 w-1/2 rounded-xl border border-charcoal/15 bg-ivory px-3 text-xs text-charcoal outline-none focus:border-forest"
            />
          </div>

          {/* In Stock & Sort */}
          <div className="lg:col-span-3 flex items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-charcoal cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="h-4 w-4 rounded accent-forest"
              />
              <span>In Stock</span>
            </label>

            <div className="relative flex-1">
              <ArrowUpDown className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-charcoal-subtle" />
              <select
                aria-label="Sort products"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-10 w-full rounded-xl border border-charcoal/15 bg-ivory pl-8 pr-2 text-xs text-charcoal outline-none focus:border-forest"
              >
                <option value="featured">Sort: Featured</option>
                <option value="name-asc">Name: A – Z</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
              </select>
            </div>
          </div>
        </div>

        {/* Product Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <Skeleton key={n} className="h-[430px] w-full" />
            ))}
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {filteredProducts.length > 0 ? (
              <motion.div layout className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredProducts.map((product, index) => (
                  <ProductCard key={product.id} product={product} index={index} />
                ))}
              </motion.div>
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="rounded-3xl border border-charcoal/10 bg-cream p-12 text-center"
              >
                <p className="font-serif text-2xl text-charcoal">No matching dairy products found</p>
                <p className="mt-2 text-sm text-charcoal-muted">
                  Adjust your filters or clear search criteria to view all available products.
                </p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="mt-6 rounded-full bg-forest px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-ivory cursor-pointer"
                >
                  Reset All Filters
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </SectionContainer>
    </PageTransition>
  );
}
