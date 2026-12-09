// Interactive smoke: fallback storefront behavior (no Supabase configured).
// Owner-confirmed catalogue + zero opening stock means Add-to-Cart must be
// DISABLED until the owner enters real stock counts in /admin/inventory.
import { chromium } from 'playwright';

const BASE = process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (err) => errors.push(err.message));

const results = [];
const check = (label, cond) => {
  results.push([label, Boolean(cond)]);
  console.log(`${cond ? 'PASS' : 'FAIL'} ${label}`);
};

await page.goto(`${BASE}/products/buffalo-milk`, { waitUntil: 'networkidle' });
const pdp = await page.textContent('body');
check('PDP shows Buffalo Milk', pdp?.includes('Buffalo Milk'));
check('PDP shows owner-confirmed price ₹84', pdp?.includes('84'));
check('PDP indicates out of stock (opening stock = 0)', /out of stock/i.test(pdp ?? ''));

const addBtn = page.getByRole('button', { name: /add to cart/i }).first();
check('Add to Cart is disabled while stock is 0', await addBtn.isDisabled().catch(() => false));

await page.goto(`${BASE}/products/khoya-mawa`, { waitUntil: 'networkidle' });
const khoya = await page.textContent('body');
check('Unpriced Khoya is hidden (404-like state)', !khoya?.includes('Add to Cart'));

await page.goto(`${BASE}/products/gir-cow-ghee`, { waitUntil: 'networkidle' });
const ghee = await page.textContent('body');
check('Gir Cow Ghee shows ₹1,600 per kg', ghee?.includes('1,600'));

await page.goto(`${BASE}/products/plain-buttermilk`, { waitUntil: 'networkidle' });
const btm = await page.textContent('body');
check('Plain Buttermilk shows ₹50', /50/.test(btm ?? ''));

await page.goto(`${BASE}/cart`, { waitUntil: 'networkidle' });
const cart = await page.textContent('body');
check('Cart renders (empty state)', /cart/i.test(cart ?? ''));

await page.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
const checkout = await page.textContent('body');
check('Checkout renders', /checkout/i.test(checkout ?? ''));

const fatal = errors.filter((e) => !e.includes('fonts'));
check('No page errors', fatal.length === 0);
if (fatal.length) console.log(fatal);

await browser.close();
const failed = results.filter(([, ok]) => !ok);
process.exit(failed.length ? 1 : 0);
