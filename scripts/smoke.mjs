/**
 * Quick smoke test: launches Chromium against the preview server,
 * loads the page, and prints console errors / page errors.
 * Run via: `node scripts/smoke.mjs`.
 */
import { chromium } from '@playwright/test';

const URL = process.env.SMOKE_URL ?? 'http://localhost:4173/';

const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-webgl'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await ctx.newPage();

const errors = [];
const warnings = [];
const messages = [];

page.on('console', (msg) => {
  const type = msg.type();
  const text = msg.text();
  if (type === 'error') errors.push(text);
  else if (type === 'warning') warnings.push(text);
  else messages.push(`[${type}] ${text}`);
});
page.on('pageerror', (err) => {
  errors.push(`pageerror: ${err.stack ?? err.message}`);
});

const t0 = Date.now();
await page.goto(URL, { waitUntil: 'load', timeout: 30000 });
await page.waitForTimeout(2000);
const ms = Date.now() - t0;

const canvasInfo = await page.evaluate(() => {
  const canvas = document.querySelector('#canvas-mount canvas');
  if (!canvas) return null;
  return { w: canvas.width, h: canvas.height };
});

console.log(`URL: ${URL}`);
console.log(`Loaded in ${ms} ms`);
console.log(`Canvas: ${canvasInfo ? `${canvasInfo.w}x${canvasInfo.h}` : 'NOT FOUND'}`);
console.log(`Console errors: ${errors.length}`);
for (const e of errors.slice(0, 10)) console.log('  -', e.slice(0, 400));
console.log(`Console warnings: ${warnings.length}`);
for (const w of warnings.slice(0, 5)) console.log('  -', w.slice(0, 400));
if (process.env.SMOKE_VERBOSE) {
  console.log(`Other messages: ${messages.length}`);
  for (const m of messages.slice(0, 20)) console.log('  -', m.slice(0, 400));
}

await browser.close();
process.exit(errors.length > 0 ? 1 : 0);
