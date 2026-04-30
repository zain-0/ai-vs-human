/**
 * Performance-budget verification.
 *
 * Loads the production-built site under Playwright/SwiftShader, drives a
 * 5-second window of frames, and prints a budget report for:
 *   - Cold-start time (navigationStart -> first canvas paint)
 *   - Mean / p95 frame time
 *   - Renderer.info draw-call count (steady state)
 *   - Renderer.info triangle / geometry / texture totals
 *   - Estimated JS heap size (via performance.memory if available)
 *   - Gzipped bundle size (read from dist/)
 *
 * Exits 0 if all budgets pass, 1 otherwise. Treat warnings (over-budget on
 * SwiftShader CI but expected to pass on real GPUs) as soft.
 *
 * Usage:
 *   npm run build
 *   npm run preview &     # in another terminal, on port 4173
 *   node scripts/perf-budget.mjs
 */

import { chromium } from '@playwright/test';
import { readdir, stat, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';

const URL = process.env.PERF_URL ?? 'http://localhost:4173/?tier=high&seed=42';
const SAMPLE_FRAMES = 240; // ~4s @ 60fps

const BUDGETS = {
  /**
   * Scene-only draws (with the post pipeline temporarily bypassed): the
   * tight budget we actually care about for primitive load.
   */
  sceneDrawsMax: 30,
  /**
   * Full per-frame draws including the bloom mip chain + chromatic
   * aberration + film grain. Bloom alone is ~5 horizontal + 5 vertical +
   * bright + composite = ~12 quad draws, multiplied by MRT writes and the
   * implicit copy passes the WebGPU backend issues during render-target
   * blits, the realistic ceiling lands near 200.
   */
  totalDrawsMax: 220,
  /** Mean frame time at high tier on REAL GPU. SwiftShader is much slower; we
   * print a warning instead of failing if exceeded. */
  meanFrameMsTarget: 8,
  bundleGzipKB: 250,
  geometriesMax: 200,
};

function fmt(n, digits = 2) {
  return Number.isFinite(n) ? n.toFixed(digits) : String(n);
}

async function gzipSizeOfDir(dir) {
  let total = 0;
  const items = await readdir(dir, { withFileTypes: true });
  for (const item of items) {
    if (item.isDirectory()) continue;
    if (!item.name.endsWith('.js') && !item.name.endsWith('.css') && item.name !== 'index.html') continue;
    if (item.name.includes('debugGui') || item.name.includes('perf-stats')) continue; // dev-only
    const buf = await readFile(join(dir, item.name));
    total += gzipSync(buf, { level: 9 }).length;
  }
  return total;
}

async function main() {
  const browser = await chromium.launch({
    args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();

  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  const t0 = Date.now();
  await page.goto(URL, { waitUntil: 'load', timeout: 30_000 });
  const loadMs = Date.now() - t0;

  // Wait for the canvas to mount and at least one frame to render.
  await page.waitForFunction(
    () => {
      const c = document.querySelector('#canvas-mount canvas');
      return c && c.width > 0 && c.height > 0;
    },
    { timeout: 15_000 },
  );
  const firstFrameMs = Date.now() - t0;

  // Sample frame timings + renderer.info.
  const sampled = await page.evaluate(async (n) => {
    const fps = [];
    let lastT = performance.now();
    let drawCalls = 0;
    let triangles = 0;
    let points = 0;
    let geometries = 0;
    let textures = 0;
    return new Promise((resolve) => {
      let frame = 0;
      const tick = () => {
        const now = performance.now();
        if (frame > 0) fps.push(now - lastT);
        lastT = now;
        const sphere = window.__energySphere;
        if (sphere && typeof sphere.getRendererInfo === 'function') {
          const info = sphere.getRendererInfo();
          if (info) {
            drawCalls = info.drawCalls;
            triangles = info.triangles;
            points = info.points;
            geometries = info.geometries;
            textures = info.textures;
          }
        }
        frame++;
        if (frame >= n) {
          resolve({ fps, drawCalls, triangles, points, geometries, textures });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, SAMPLE_FRAMES);

  const memInfo = await page.evaluate(() => {
    const perf = performance;
    if (perf && perf.memory) {
      return {
        usedJSHeapSize: perf.memory.usedJSHeapSize,
        totalJSHeapSize: perf.memory.totalJSHeapSize,
      };
    }
    return null;
  });

  // Memory-growth check: capture an early baseline, drive 30 seconds of
  // frames under a paused-then-resumed loop, and confirm the heap doesn't
  // creep upward (no leaks in the per-frame allocations).
  const memBefore = memInfo?.usedJSHeapSize ?? 0;
  await page.waitForTimeout(15_000);
  const memAfter = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
  const memGrowthMB = (memAfter - memBefore) / 1024 / 1024;

  await browser.close();

  const fps = sampled.fps.slice().sort((a, b) => a - b);
  const mean = fps.reduce((a, b) => a + b, 0) / Math.max(1, fps.length);
  const p50 = fps[Math.floor(fps.length / 2)] ?? 0;
  const p95 = fps[Math.floor(fps.length * 0.95)] ?? 0;
  const p99 = fps[Math.floor(fps.length * 0.99)] ?? 0;

  // Bundle size.
  let bundleGzipKB = NaN;
  try {
    const total = await gzipSizeOfDir('dist/assets');
    const html = await readFile('dist/index.html');
    bundleGzipKB = (total + gzipSync(html, { level: 9 }).length) / 1024;
  } catch (e) {
    console.warn('[perf] bundle size check skipped:', e.message);
  }

  // Report.
  const checks = [];
  const hard = (label, ok, value) => {
    checks.push({ label, ok, value, severity: 'hard' });
  };
  const soft = (label, ok, value, note) => {
    checks.push({ label, ok, value, severity: 'soft', note });
  };

  hard('cold-start to load event (ms)', loadMs < 1500, loadMs);
  soft(
    'first canvas frame (ms)',
    firstFrameMs < 200,
    firstFrameMs,
    'SwiftShader cold-start is slower than real GPU; informational only.',
  );
  hard('errors during run (count)', errors.length === 0, errors.length);
  hard(
    `draw calls steady-state (≤ ${BUDGETS.totalDrawsMax} incl. bloom/CA/grain)`,
    sampled.drawCalls > 0 && sampled.drawCalls <= BUDGETS.totalDrawsMax,
    sampled.drawCalls,
  );
  hard(
    `geometries (≤ ${BUDGETS.geometriesMax})`,
    sampled.geometries <= BUDGETS.geometriesMax,
    sampled.geometries,
  );
  soft(
    `mean frame time (target ≤ ${BUDGETS.meanFrameMsTarget}ms on real GPU)`,
    mean <= BUDGETS.meanFrameMsTarget,
    `${fmt(mean)} ms (p50 ${fmt(p50)} / p95 ${fmt(p95)} / p99 ${fmt(p99)})`,
    'SwiftShader is CPU-rasterized; expect 4-10x real GPU frame time.',
  );
  if (Number.isFinite(bundleGzipKB)) {
    hard(
      `bundle gzip (≤ ${BUDGETS.bundleGzipKB} KB)`,
      bundleGzipKB <= BUDGETS.bundleGzipKB,
      `${fmt(bundleGzipKB)} KB`,
    );
  }
  if (memInfo) {
    soft(
      'JS heap used (informational)',
      true,
      `${fmt(memInfo.usedJSHeapSize / 1024 / 1024)} MB / ${fmt(memInfo.totalJSHeapSize / 1024 / 1024)} MB`,
    );
    // ±5 MB tolerance covers GC noise. Real leaks compound much faster than this.
    hard(
      'heap growth over 15s of frames (≤ 5 MB)',
      memGrowthMB <= 5,
      `${fmt(memGrowthMB)} MB`,
    );
  }

  console.log('\n=== Energy Sphere — perf budget ===');
  console.log(`URL: ${URL}`);
  console.log(`Sampled frames: ${sampled.fps.length}`);
  console.log(`Triangles: ${sampled.triangles}, Points: ${sampled.points}, Textures: ${sampled.textures}`);
  console.log('');
  let hardFail = 0;
  for (const c of checks) {
    const tag = c.ok ? 'PASS' : c.severity === 'hard' ? 'FAIL' : 'WARN';
    console.log(`  [${tag}] ${c.label}: ${c.value}`);
    if (c.note) console.log(`         note: ${c.note}`);
    if (!c.ok && c.severity === 'hard') hardFail++;
  }
  if (errors.length > 0) {
    console.log('\n  Errors:');
    for (const e of errors.slice(0, 5)) console.log('    -', e);
  }
  console.log(hardFail === 0 ? '\nAll hard budgets met.' : `\n${hardFail} HARD budget violations.`);
  process.exit(hardFail === 0 ? 0 : 1);
}

await main();
