export type CategorySlug =
  | 'fresh-milk'
  | 'clarified-ghee'
  | 'cultured-dairy'
  | 'dairy-solids';

export interface ProductVariant {
  id: string;
  label: string;
  /** Dynamically controlled by admin in Supabase; never hardcoded in frontend */
  priceInr: number | null;
  inStock: boolean;
}

export interface ProductCatalogItem {
  slug: string;
  name: string;
  categorySlug: CategorySlug;
  categoryLabel: string;
  dairySource: 'Gir Cow' | 'Buffalo' | 'Traditional Dairy';
  tagline: string;
  description: string;
  culinaryNotes: string[];
  fulfillmentAvailable: ('Home Delivery' | 'Shop Pickup')[];
  placeholderImage: string;
  placeholderCaption: string;
  isTemporaryAsset: true;
  featured: boolean;
  /** Populated strictly from Supabase admin records once connected */
  variants: ProductVariant[];
}

export interface ProductCategory {
  slug: CategorySlug;
  indexNumber: string;
  name: string;
  subtitle: string;
  description: string;
  productNames: string[];
  placeholderImage: string;
}
