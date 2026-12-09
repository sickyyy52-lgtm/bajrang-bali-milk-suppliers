import { useQuery } from '@tanstack/react-query';
import {
  fetchBusinessSettings,
  fetchStoreCategories,
  fetchStoreProductBySlug,
  fetchStoreProducts,
} from '@/services/catalogService';

export const CATALOG_KEYS = {
  categories: (includeInactive = false) => ['categories', { includeInactive }] as const,
  products: (includeInactive = false) => ['products', { includeInactive }] as const,
  productBySlug: (slug: string) => ['product', slug] as const,
  settings: ['business-settings'] as const,
};

export function useStoreCategories(includeInactive = false) {
  return useQuery({
    queryKey: CATALOG_KEYS.categories(includeInactive),
    queryFn: () => fetchStoreCategories(includeInactive),
  });
}

export function useStoreProducts(includeInactive = false) {
  return useQuery({
    queryKey: CATALOG_KEYS.products(includeInactive),
    queryFn: () => fetchStoreProducts(includeInactive),
  });
}

export function useStoreProductBySlug(slug: string) {
  return useQuery({
    queryKey: CATALOG_KEYS.productBySlug(slug),
    queryFn: () => fetchStoreProductBySlug(slug),
    enabled: Boolean(slug),
  });
}

export function useBusinessSettings() {
  return useQuery({
    queryKey: CATALOG_KEYS.settings,
    queryFn: fetchBusinessSettings,
  });
}
