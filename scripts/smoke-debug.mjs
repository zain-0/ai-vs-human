/**
 * Verifies the dev-only debug GUI renders when ?debug=1 is set.
 * Usage: SMOKE_URL=http://localhost:4174/ node scripts/smoke-debug.mjs
 */
import { chromium } from '@playwright/test';

const URL = (process.env.SMOKE_URL ?? 'http://localhost:4173/') + '?debug=1';

const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForTimeout(2500);

const guiInfo = await page.evaluate(() => {
  const root = document.querySelector('.lil-gui');
  if (!root) return null;
  return {
    present: true,
    width: root.clientWidth,
    height: root.clientHeight,
    controllers: root.querySelectorAll('.controller').length,
  };
});
const booted = await page.evaluate(() => document.body.classList.contains('booted'));

console.log('URL:', URL);
console.log('errors:', errors.length);
for (const e of errors.slice(0, 5)) console.log('  -', e.slice(0, 300));
console.log('booted class:', booted);
console.log('gui:', JSON.stringify(guiInfo, null, 2));

await browser.close();
process.exit(errors.length > 0 || !guiInfo ? 1 : 0);
