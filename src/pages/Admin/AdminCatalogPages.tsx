import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Edit3,
  History,
  ImagePlus,
  Plus,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  deleteCategoryAdmin,
  deleteProductAdmin,
  deleteVariantAdmin,
  fetchPriceHistoryAdmin,
  fetchStoreCategories,
  fetchStoreProducts,
  uploadProductImage,
  upsertCategoryAdmin,
  upsertProductAdmin,
  upsertVariantAdmin,
} from '@/services/catalogService';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { formatDateTime, formatInr } from '@/lib/formatters';
import type { StoreCategory, StoreProduct, StoreVariant } from '@/types/database';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/* ============================================================================
 * 2. ADMIN PRODUCTS MANAGEMENT (/admin/products)
 * ============================================================================ */
export function AdminProductsPage() {
  const queryClient = useQueryClient();
  const { data: products = [] } = useQuery({
    queryKey: ['products', { includeInactive: true }],
    queryFn: () => fetchStoreProducts(true),
  });
  const { data: categories = [] } = useQuery({
    queryKey: ['categories', { includeInactive: true }],
    queryFn: () => fetchStoreCategories(true),
  });

  const [editing, setEditing] = useState<StoreProduct | null>(null);
  const [showEditor, setShowEditor] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [dairySource, setDairySource] = useState('Gir Cow');
  const [shortDesc, setShortDesc] = useState('');
  const [description, setDescription] = useState('');
  const [culinaryCsv, setCulinaryCsv] = useState('');
  const [primaryImageUrl, setPrimaryImageUrl] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [allowDelivery, setAllowDelivery] = useState(true);
  const [allowPickup, setAllowPickup] = useState(true);
  const [sortOrder, setSortOrder] = useState('1');

  const openNew = () => {
    setEditing(null);
    setName('');
    setSlug('');
    setCategoryId(categories[0]?.id ?? '');
    setDairySource('Gir Cow');
    setShortDesc('');
    setDescription('');
    setCulinaryCsv('');
    setPrimaryImageUrl('');
    setIsFeatured(false);
    setIsActive(true);
    setAllowDelivery(true);
    setAllowPickup(true);
    setSortOrder(String(products.length + 1));
    setShowEditor(true);
  };

  const openEdit = (p: StoreProduct) => {
    setEditing(p);
    setName(p.name);
    setSlug(p.slug);
    setCategoryId(p.category_id ?? '');
    setDairySource(p.dairy_source);
    setShortDesc(p.short_description);
    setDescription(p.description);
    setCulinaryCsv(p.culinary_notes.join(', '));
    setPrimaryImageUrl(p.primary_image_url ?? '');
    setIsFeatured(p.is_featured);
    setIsActive(p.is_active);
    setAllowDelivery(p.allow_delivery);
    setAllowPickup(p.allow_pickup);
    setSortOrder(String(p.sort_order));
    setShowEditor(true);
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const publicUrl = await uploadProductImage(file);
      setPrimaryImageUrl(publicUrl);
      toast.success('Product image uploaded to Supabase Storage.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Product name is required.');
      return;
    }
    setIsSaving(true);
    try {
      await upsertProductAdmin({
        id: editing?.id,
        category_id: categoryId || null,
        slug: (slug.trim() || slugify(name)),
        name: name.trim(),
        dairy_source: dairySource.trim() || 'Traditional Dairy',
        short_description: shortDesc.trim(),
        description: description.trim(),
        culinary_notes: culinaryCsv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        primary_image_url: primaryImageUrl.trim() || null,
        is_featured: isFeatured,
        is_active: isActive,
        allow_delivery: allowDelivery,
        allow_pickup: allowPickup,
        sort_order: Number(sortOrder) || 0,
      });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success(editing ? 'Product updated.' : 'Product created.');
      setShowEditor(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (p: StoreProduct) => {
    if (!window.confirm(`Delete "${p.name}" and all its variants permanently?`)) return;
    try {
      await deleteProductAdmin(p.id);
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      toast.success('Product deleted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete product.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Products Management
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Create, edit, enable/disable products, and upload official product photography.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={openNew}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
        >
          Add Product
        </Button>
      </div>

      {showEditor && (
        <form
          onSubmit={handleSave}
          className="rounded-3xl border border-forest/25 bg-cream p-6 sm:p-8 space-y-5"
        >
          <h2 className="font-serif text-2xl font-medium text-charcoal">
            {editing ? `Edit Product: ${editing.name}` : 'Create New Product'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Product Name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!editing) setSlug(slugify(e.target.value));
              }}
            />
            <Input label="URL Slug" value={slug} onChange={(e) => setSlug(e.target.value)} />
            <Input
              label="Dairy Source (Gir Cow, Buffalo...)"
              value={dairySource}
              onChange={(e) => setDairySource(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle mb-1">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="h-12 w-full rounded-2xl border border-charcoal/15 bg-ivory px-4 text-sm text-charcoal"
              >
                <option value="">Uncategorized</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Display Sort Order"
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>

          <Input
            label="Short Tagline"
            value={shortDesc}
            onChange={(e) => setShortDesc(e.target.value)}
          />
          <Textarea
            label="Full Editorial Description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Input
            label="Culinary Notes (Comma-separated)"
            value={culinaryCsv}
            onChange={(e) => setCulinaryCsv(e.target.value)}
          />

          {/* Image Upload & URL */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            <div className="sm:col-span-8">
              <Input
                label="Primary Product Image URL (Leave blank for temporary placeholder)"
                value={primaryImageUrl}
                onChange={(e) => setPrimaryImageUrl(e.target.value)}
              />
            </div>
            <div className="sm:col-span-4">
              <label className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-dashed border-forest/40 bg-ivory px-4 text-xs font-semibold text-forest hover:bg-forest/5 cursor-pointer">
                <ImagePlus className="h-4 w-4" />
                <span>{isUploading ? 'Uploading...' : 'Upload to Storage'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleImageFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap gap-6 text-xs font-medium text-charcoal">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Active (Visible on Storefront)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Featured on Homepage</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowDelivery}
                onChange={(e) => setAllowDelivery(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Allow Home Delivery</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={allowPickup}
                onChange={(e) => setAllowPickup(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Allow Shop Pickup</span>
            </label>
          </div>

          <div className="flex gap-3 pt-2">
            <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
              Save Product
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowEditor(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      <div className="rounded-3xl border border-charcoal/10 bg-cream overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="bg-ivory text-[10px] uppercase tracking-wider text-charcoal-subtle">
              <tr>
                <th className="px-4 py-3.5">Product</th>
                <th className="px-4 py-3.5">Category</th>
                <th className="px-4 py-3.5">Variants</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-charcoal/8">
              {products.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <img
                        src={p.resolved_image_url}
                        alt={p.name}
                        className="h-11 w-11 rounded-xl object-cover shrink-0"
                      />
                      <div>
                        <p className="font-semibold text-charcoal">{p.name}</p>
                        <p className="text-xs text-charcoal-muted">
                          {p.dairy_source} {p.is_featured ? '· Featured' : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-charcoal-muted">{p.category_name}</td>
                  <td className="px-4 py-3.5">{p.variants.length} variant(s)</td>
                  <td className="px-4 py-3.5">
                    <span
                      className={
                        p.is_active
                          ? 'rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800'
                          : 'rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-semibold text-stone-600'
                      }
                    >
                      {p.is_active ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right space-x-3">
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      className="inline-flex items-center gap-1 font-semibold text-forest hover:underline cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(p)}
                      className="inline-flex items-center gap-1 font-semibold text-rose-700 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. ADMIN CATEGORIES MANAGEMENT (/admin/categories)
 * ============================================================================ */
export function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const { data: categories = [] } = useQuery({
    queryKey: ['categories', { includeInactive: true }],
    queryFn: () => fetchStoreCategories(true),
  });

  const [editing, setEditing] = useState<StoreCategory | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState('1');
  const [isActive, setIsActive] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const openNew = () => {
    setEditing(null);
    setName('');
    setSlug('');
    setSubtitle('');
    setDescription('');
    setSortOrder(String(categories.length + 1));
    setIsActive(true);
    setShowForm(true);
  };

  const openEdit = (cat: StoreCategory) => {
    setEditing(cat);
    setName(cat.name);
    setSlug(cat.slug);
    setSubtitle(cat.subtitle ?? '');
    setDescription(cat.description ?? '');
    setSortOrder(String(cat.sort_order));
    setIsActive(cat.is_active);
    setShowForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await upsertCategoryAdmin({
        id: editing?.id,
        name: name.trim(),
        slug: slug.trim() || slugify(name),
        subtitle: subtitle.trim() || null,
        description: description.trim() || null,
        sort_order: Number(sortOrder) || 0,
        is_active: isActive,
      });
      await queryClient.invalidateQueries({ queryKey: ['categories'] });
      toast.success(editing ? 'Category updated.' : 'Category created.');
      setShowForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save category.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Product Categories
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Organize dairy products into clean navigation categories.
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={openNew}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
        >
          Add Category
        </Button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSave}
          className="rounded-3xl border border-forest/25 bg-cream p-6 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Input
              label="Category Name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!editing) setSlug(slugify(e.target.value));
              }}
            />
            <Input label="Slug" value={slug} onChange={(e) => setSlug(e.target.value)} />
            <Input
              label="Sort Order"
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
          </div>
          <Input
            label="Subtitle"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
          />
          <Textarea
            label="Description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <label className="inline-flex items-center gap-2 text-xs text-charcoal cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-forest"
            />
            <span>Active</span>
          </label>
          <div className="flex gap-3">
            <Button type="submit" variant="primary" size="sm">
              Save Category
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowForm(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {categories.map((cat) => (
          <div
            key={cat.id}
            className="rounded-3xl border border-charcoal/10 bg-cream p-5 flex items-start justify-between gap-4"
          >
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-gold-deep">
                Order #{cat.sort_order} · {cat.is_active ? 'Active' : 'Hidden'}
              </span>
              <h3 className="mt-1 font-serif text-2xl font-medium text-charcoal">{cat.name}</h3>
              {cat.subtitle && <p className="text-xs text-charcoal-muted">{cat.subtitle}</p>}
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => openEdit(cat)}
                className="font-semibold text-forest hover:underline cursor-pointer"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm(`Delete category "${cat.name}"?`)) return;
                  try {
                    await deleteCategoryAdmin(cat.id);
                    await queryClient.invalidateQueries({ queryKey: ['categories'] });
                    toast.success('Category deleted.');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Delete failed.');
                  }
                }}
                className="font-semibold text-rose-700 hover:underline cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. ADMIN PRODUCT VARIANTS & PRICING (/admin/variants)
 * ============================================================================ */
export function AdminVariantsPricingPage() {
  const queryClient = useQueryClient();
  const { data: products = [] } = useQuery({
    queryKey: ['products', { includeInactive: true }],
    queryFn: () => fetchStoreProducts(true),
  });
  const { data: priceHistory = [] } = useQuery({
    queryKey: ['admin-price-history'],
    queryFn: () => fetchPriceHistoryAdmin(30),
  });

  const [selectedProductId, setSelectedProductId] = useState<string>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingVariant, setEditingVariant] = useState<StoreVariant | null>(null);

  const [formProductId, setFormProductId] = useState('');
  const [label, setLabel] = useState('');
  const [sku, setSku] = useState('');
  const [unitName, setUnitName] = useState('ml');
  const [unitValue, setUnitValue] = useState('500');
  const [priceInr, setPriceInr] = useState('');
  const [comparePriceInr, setComparePriceInr] = useState('');
  const [initialStock, setInitialStock] = useState('0');
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);

  // Quick inline price state map
  const [quickPrices, setQuickPrices] = useState<Record<string, string>>({});

  const openNew = () => {
    setEditingVariant(null);
    setFormProductId(
      selectedProductId !== 'all' ? selectedProductId : (products[0]?.id ?? '')
    );
    setLabel('');
    setSku('');
    setUnitName('ml');
    setUnitValue('500');
    setPriceInr('');
    setComparePriceInr('');
    setInitialStock('0');
    setIsDefault(false);
    setIsActive(true);
    setShowForm(true);
  };

  const openEdit = (v: StoreVariant) => {
    setEditingVariant(v);
    setFormProductId(v.product_id);
    setLabel(v.label);
    setSku(v.sku ?? '');
    setUnitName(v.unit_name);
    setUnitValue(String(v.unit_value));
    setPriceInr(v.price_inr !== null ? String(v.price_inr) : '');
    setComparePriceInr(v.compare_at_price_inr !== null ? String(v.compare_at_price_inr) : '');
    setInitialStock(String(v.physical_stock_quantity ?? v.stock_quantity));
    setIsDefault(v.is_default);
    setIsActive(v.is_active);
    setShowForm(true);
  };

  const handleSaveVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formProductId || !label.trim()) {
      toast.error('Product and Variant label are required.');
      return;
    }
    try {
      await upsertVariantAdmin({
        id: editingVariant?.id,
        product_id: formProductId,
        sku: sku.trim() || null,
        label: label.trim(),
        unit_name: unitName.trim() || 'unit',
        unit_value: Number(unitValue) || 1,
        price_inr: priceInr.trim() === '' ? null : Number(priceInr),
        compare_at_price_inr: comparePriceInr.trim() === '' ? null : Number(comparePriceInr),
        is_default: isDefault,
        is_active: isActive,
        sort_order: editingVariant?.sort_order ?? 1,
        initial_stock: Number(initialStock) || 0,
      });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-price-history'] });
      toast.success(editingVariant ? 'Variant updated.' : 'Variant added.');
      setShowForm(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save variant.');
    }
  };

  const handleQuickPriceSave = async (v: StoreVariant) => {
    const raw = quickPrices[v.id];
    if (raw === undefined) return;
    const parsed = raw.trim() === '' ? null : Number(raw);
    if (parsed !== null && (Number.isNaN(parsed) || parsed < 0)) {
      toast.error('Enter a valid non-negative INR price.');
      return;
    }
    try {
      await upsertVariantAdmin({
        id: v.id,
        product_id: v.product_id,
        sku: v.sku,
        label: v.label,
        unit_name: v.unit_name,
        unit_value: v.unit_value,
        price_inr: parsed,
        compare_at_price_inr: v.compare_at_price_inr,
        is_default: v.is_default,
        is_active: v.is_active,
        sort_order: v.sort_order,
      });
      await queryClient.invalidateQueries({ queryKey: ['products'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-price-history'] });
      toast.success(`Updated price for ${v.label} to ${formatInr(parsed)}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to update price.');
    }
  };

  const filteredProducts =
    selectedProductId === 'all'
      ? products
      : products.filter((p) => p.id === selectedProductId);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium text-charcoal">
            Product Variants & Pricing
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-charcoal-muted">
            Define pack sizes, units, and exact INR prices. Changes immediately update the
            storefront and checkout.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedProductId}
            onChange={(e) => setSelectedProductId(e.target.value)}
            className="h-10 rounded-xl border border-charcoal/15 bg-cream px-3 text-xs font-semibold text-charcoal"
          >
            <option value="all">All Products</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <Button
            variant="primary"
            size="sm"
            onClick={openNew}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Add Variant
          </Button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleSaveVariant}
          className="rounded-3xl border border-forest/25 bg-cream p-6 space-y-4"
        >
          <h2 className="font-serif text-2xl font-medium text-charcoal">
            {editingVariant ? `Edit Variant: ${editingVariant.label}` : 'Add Product Variant'}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-charcoal-subtle mb-1">
                Product
              </label>
              <select
                value={formProductId}
                disabled={Boolean(editingVariant)}
                onChange={(e) => setFormProductId(e.target.value)}
                className="h-12 w-full rounded-2xl border border-charcoal/15 bg-ivory px-4 text-sm text-charcoal"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Variant Label (e.g. 500 ml, 1 kg Pack)"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <Input label="SKU (Optional)" value={sku} onChange={(e) => setSku(e.target.value)} />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <Input
              label="Unit Value"
              type="number"
              value={unitValue}
              onChange={(e) => setUnitValue(e.target.value)}
            />
            <Input
              label="Unit (ml, L, g, kg)"
              value={unitName}
              onChange={(e) => setUnitName(e.target.value)}
            />
            <Input
              label="Price (₹ INR)"
              type="number"
              step="0.01"
              value={priceInr}
              onChange={(e) => setPriceInr(e.target.value)}
            />
            <Input
              label="MRP / Compare (₹)"
              type="number"
              step="0.01"
              value={comparePriceInr}
              onChange={(e) => setComparePriceInr(e.target.value)}
            />
            <Input
              label="Stock Qty"
              type="number"
              value={initialStock}
              onChange={(e) => setInitialStock(e.target.value)}
            />
          </div>

          <div className="flex gap-6 text-xs text-charcoal">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Default Variant</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-forest"
              />
              <span>Active</span>
            </label>
          </div>

          <div className="flex gap-3">
            <Button type="submit" variant="primary" size="sm">
              Save Variant
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowForm(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}

      {/* Variants Table Grouped by Product */}
      <div className="space-y-5">
        {filteredProducts.map((product) => (
          <div
            key={product.id}
            className="rounded-3xl border border-charcoal/10 bg-cream p-5 sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-charcoal/10 pb-3 mb-4">
              <div>
                <h2 className="font-serif text-2xl font-medium text-charcoal">{product.name}</h2>
                <p className="text-xs text-charcoal-muted">{product.category_name}</p>
              </div>
              <span className="text-xs text-charcoal-subtle">
                {product.variants.length} variant(s)
              </span>
            </div>

            {product.variants.length === 0 ? (
              <p className="text-xs text-charcoal-muted">No variants defined yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead className="text-[10px] uppercase tracking-wider text-charcoal-subtle border-b border-charcoal/8">
                    <tr>
                      <th className="py-2.5 pr-3">Variant</th>
                      <th className="py-2.5 pr-3">SKU</th>
                      <th className="py-2.5 pr-3">Current Price</th>
                      <th className="py-2.5 pr-3">Quick Set Price (₹)</th>
                      <th className="py-2.5 pr-3">Stock</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-charcoal/8">
                    {product.variants.map((v) => (
                      <tr key={v.id}>
                        <td className="py-3 pr-3 font-semibold text-charcoal">
                          {v.label}{' '}
                          {v.is_default && (
                            <span className="ml-1 rounded bg-gold/25 px-1.5 py-0.5 text-[10px] text-forest-deep">
                              Default
                            </span>
                          )}
                        </td>
                        <td className="py-3 pr-3 font-mono text-xs text-charcoal-muted">
                          {v.sku || '—'}
                        </td>
                        <td className="py-3 pr-3 font-semibold text-forest">
                          {formatInr(v.price_inr)}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              placeholder={v.price_inr !== null ? String(v.price_inr) : 'Enter ₹'}
                              value={quickPrices[v.id] ?? ''}
                              onChange={(e) =>
                                setQuickPrices((prev) => ({ ...prev, [v.id]: e.target.value }))
                              }
                              className="h-8 w-24 rounded-lg border border-charcoal/20 bg-ivory px-2.5 text-xs text-charcoal outline-none focus:border-forest"
                            />
                            <button
                              type="button"
                              onClick={() => void handleQuickPriceSave(v)}
                              title="Save price"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-forest text-ivory hover:bg-forest-soft cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 pr-3">{(v.physical_stock_quantity ?? v.stock_quantity)}</td>
                        <td className="py-3 text-right space-x-3">
                          <button
                            type="button"
                            onClick={() => openEdit(v)}
                            className="font-semibold text-forest hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Delete variant "${v.label}"?`)) return;
                              try {
                                await deleteVariantAdmin(v.id);
                                await queryClient.invalidateQueries({ queryKey: ['products'] });
                                toast.success('Variant deleted.');
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : 'Delete failed.');
                              }
                            }}
                            className="font-semibold text-rose-700 hover:underline cursor-pointer"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Price Change Audit Trail */}
      <div className="rounded-3xl border border-charcoal/10 bg-cream p-6">
        <div className="flex items-center gap-2 mb-4">
          <History className="h-4 w-4 text-forest" />
          <h2 className="font-serif text-2xl font-medium text-charcoal">
            Recent Price Change History
          </h2>
        </div>
        {priceHistory.length === 0 ? (
          <p className="text-xs text-charcoal-muted">
            Every variant price change is automatically recorded here by PostgreSQL trigger.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-charcoal/10 uppercase text-charcoal-subtle">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Product & Variant</th>
                  <th className="py-2 pr-3">Previous Price</th>
                  <th className="py-2">New Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-charcoal/8">
                {priceHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 pr-3 text-charcoal-muted">
                      {formatDateTime(h.created_at)}
                    </td>
                    <td className="py-2.5 pr-3 font-medium text-charcoal">
                      {h.product_name} ({h.variant_label})
                    </td>
                    <td className="py-2.5 pr-3">{formatInr(h.old_price_inr)}</td>
                    <td className="py-2.5 font-semibold text-forest">
                      {formatInr(h.new_price_inr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
