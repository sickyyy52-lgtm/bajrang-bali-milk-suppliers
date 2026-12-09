-- ============================================================================
-- BAJRANG BALI MILK SUPPLIERS — MIGRATION 06: OWNER-CONFIRMED CATALOGUE & PRICES
-- ============================================================================
-- Owner-provided selling prices (all per confirmed unit):
--   Buffalo Milk        ₹84   per 1 Litre
--   Gir Cow Milk        ₹100  per 1 Litre
--   Gir Cow Ghee        ₹1,600 per 1 kg
--   Buffalo Ghee (Bilona) ₹1,500 per 1 kg
--   Malai Paneer        ₹450  per kg
--   Malai Buttermilk    ₹60   per 1 Litre
--   Plain Buttermilk    ₹50   per 1 Litre
--   Gir Cow Buttermilk  ₹80   per 1 Litre
--   Khoya (Mawa)        — price NOT provided → hidden from storefront
--   Buffalo Curd        — price NOT provided → hidden from storefront
--
-- Other pack sizes remain configured but INACTIVE until the owner confirms
-- their prices in /admin/variants. No prices or units are invented here.
-- Opening stock is deliberately left at 0 — the owner enters real stock counts.
-- ============================================================================

-- 1. Buffalo Ghee → owner catalogue name (Bilona)
update public.products
   set name = 'Buffalo Ghee (Bilona)',
       dairy_source = 'Buffalo',
       short_description = 'Bilona churned, ivory-toned granular ghee valued for high-heat cooking and festive richness.',
       description = 'Traditional bilona-churned Buffalo Ghee offering deep culinary body, balanced aroma, and reliable performance across everyday cooking and sweet-making.'
 where slug = 'buffalo-ghee';

-- 2. Generic Buttermilk → Plain Buttermilk (owner catalogue line item)
update public.products
   set slug = 'plain-buttermilk',
       name = 'Plain Buttermilk',
       dairy_source = 'Traditional Dairy',
       sort_order = 5
 where slug = 'buttermilk';

-- 3. Add the two missing owner-catalogue buttermilk products
insert into public.products (
  category_id, slug, name, dairy_source, short_description, description,
  culinary_notes, is_featured, sort_order
)
values
  (
    (select id from public.categories where slug = 'cultured-dairy'),
    'malai-buttermilk',
    'Malai Buttermilk',
    'Traditional Dairy',
    'Rich, malai-finished buttermilk for a fuller, indulgent finish.',
    'Cream-enriched Malai Buttermilk prepared for households that prefer a richer, smoother churned finish alongside everyday meals.',
    array['Chilled rich accompaniment', 'Festive meal pairing', 'Spiced mattha / taak'],
    true, 9
  ),
  (
    (select id from public.categories where slug = 'cultured-dairy'),
    'gir-cow-buttermilk',
    'Gir Cow Buttermilk',
    'Gir Cow',
    'Light, gently tangy buttermilk churned from pure Gir cow milk.',
    'Clean, gently tangy Gir Cow Buttermilk prepared fresh for effortless hydration and pairing alongside everyday meals.',
    array['Chilled accompaniment', 'Spiced mattha / taak', 'Kadhi preparation'],
    false, 10
  )
on conflict (slug) do nothing;

-- 4. Hide products without confirmed prices (manageable in admin; invisible publicly)
update public.products
   set is_active = false
 where slug in ('khoya-mawa', 'buffalo-curd');

-- 5. Ghee: add per-kg sellable variants (price confirmed per kg only)
with prod as (select id, slug from public.products)
insert into public.product_variants (product_id, sku, label, unit_name, unit_value, price_inr, is_default, sort_order)
values
  ((select id from prod where slug = 'gir-cow-ghee'), 'GCG-1KG', '1 kg Jar', 'kg', 1, 1600, true, 90),
  ((select id from prod where slug = 'buffalo-ghee'), 'BG-1KG', '1 kg Jar (Bilona)', 'kg', 1, 1500, true, 90),
  ((select id from prod where slug = 'malai-buttermilk'), 'MAL-1L', '1 Litre', 'L', 1, 60, true, 1),
  ((select id from prod where slug = 'gir-cow-buttermilk'), 'GCBM-1L', '1 Litre', 'L', 1, 80, true, 1)
on conflict (sku) do nothing;

-- 6. Confirm the agreed per-unit prices on existing variants
update public.product_variants set price_inr = 84   where sku = 'BM-1L';
update public.product_variants set price_inr = 100  where sku = 'GCM-1L';
update public.product_variants set price_inr = 450  where sku = 'MP-1KG';
update public.product_variants set price_inr = 50   where sku = 'BTM-1L';

-- 7. Exactly one sellable default per confirmed product; deactivate unpriced sizes
-- Reset every default first so hidden/unpriced lines can never stay default
update public.product_variants set is_default = false;

update public.product_variants
   set is_active = (sku in
     ('BM-1L', 'GCM-1L', 'GCG-1KG', 'BG-1KG', 'MP-1KG', 'BTM-1L', 'MAL-1L', 'GCBM-1L'))
 where product_id in (select id from public.products where slug in
   ('buffalo-milk', 'gir-cow-milk', 'gir-cow-ghee', 'buffalo-ghee', 'malai-paneer',
    'plain-buttermilk', 'malai-buttermilk', 'gir-cow-buttermilk', 'khoya-mawa', 'buffalo-curd'));

update public.product_variants set is_default = true, sort_order = 1 where sku in
  ('BM-1L', 'GCM-1L', 'GCG-1KG', 'BG-1KG', 'MP-1KG', 'BTM-1L', 'MAL-1L', 'GCBM-1L');
