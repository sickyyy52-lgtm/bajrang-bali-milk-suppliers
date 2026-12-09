// Runtime smoke test (not a unit test — executed manually via `node`).
// Loads key routes in headless Chromium against the local dev server and
// fails loudly on page errors / failed module loads.
import { chromium } from 'playwright';

const BASE = process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:5173';
const routes = [
  '/',
  '/products',
  '/products/buffalo-milk',
  '/cart',
  '/checkout',
  '/track-order',
  '/login',
  '/admin/login',
  '/contact',
  '/about',
];

const browser = await chromium.launch();
const page = await browser.newPage();

const failures = [];
for (const route of routes) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  try {
    const resp = await page.goto(`${BASE}${route}`, {
      waitUntil: 'networkidle',
      timeout: 30000,
    });
    const status = resp?.status() ?? 0;
    // networkidle can be flaky with font fetch; treat navigation status as authoritative
    const bodyText = await page.textContent('body').catch(() => '');
    const booted = (bodyText?.trim().length ?? 0) > 50;
    const fatal = errors.filter(
      (e) =>
        !e.includes('fonts.g') &&
        !e.includes('net::ERR') && // offline preview: fonts/images CDN unreachable in sandbox
        !e.includes('favicon')
    );
    if (status >= 400 || !booted || fatal.length > 0) {
      failures.push({ route, status, booted, fatal });
      console.log(`FAIL ${route} (status=${status}, booted=${booted})`);
      fatal.slice(0, 3).forEach((e) => console.log(`      ${e}`));
    } else {
      console.log(`PASS ${route} (status=${status})`);
    }
  } catch (err) {
    failures.push({ route, error: String(err) });
    console.log(`FAIL ${route} — ${err}`);
  }
}

await browser.close();
if (failures.length > 0) {
  console.log(`\n${failures.length} route(s) failed`);
  process.exit(1);
}
console.log('\nAll smoke routes OK');
