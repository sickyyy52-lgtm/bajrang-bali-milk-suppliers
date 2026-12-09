import { chromium } from 'playwright';
const BASE = process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const shots = [
  ['/', 'home'],
  ['/products', 'products'],
  ['/products/buffalo-milk', 'pdp'],
  ['/checkout', 'checkout'],
  ['/admin/login', 'admin-login'],
  ['/track-order', 'track'],
];
for (const [route, name] of shots) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'networkidle', timeout: 45000 });
  await page.screenshot({ path: `/home/user/screenshots/${name}.png` });
  console.log('saved', name);
}
await browser.close();
