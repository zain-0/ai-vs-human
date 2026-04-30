/**
 * Visual regression: deterministic snapshots of the energy sphere.
 *
 * Strategy:
 *   - Force a seeded RNG via ?seed=<int> so jitter, arc directions, etc. are
 *     identical across runs and across machines.
 *   - Force test mode via ?testMode=1, which pauses the RAF loop and exposes
 *     window.__energySphere.tickTo(t) for stepped frame rendering.
 *   - Snapshot at three simulation times (t = 0.5s, 2.0s, 5.0s). The first
 *     one captures the early arc spawn cascade; the second a steady state;
 *     the third covers a longer arc-recycle window.
 *   - 2% pixel-diff tolerance handles minor SwiftShader rounding deltas
 *     between runs without losing real regression coverage.
 *
 * NOTE on WebGPU: Headless Chromium does not currently expose WebGPU on
 * Windows CI runners (we observed `No available adapters.` in dev). The
 * EnergySphere falls back to WebGL2 automatically, which is the path we
 * actually want to baseline (it's what the vast majority of users see).
 */

import { test, expect } from '@playwright/test';

// Local-only Window augmentation. The real declaration lives in src/index.ts
// but Playwright's tsconfig isn't guaranteed to pick that up — duplicating
// the minimal shape here keeps the spec file self-contained.
declare global {
  interface Window {
    __energySphereReady?: true;
    __energySphere?: { tickTo(elapsedSeconds: number): void };
  }
}

const TIMES = [
  { name: 't0_5', seconds: 0.5 },
  { name: 't2_0', seconds: 2.0 },
  { name: 't5_0', seconds: 5.0 },
];

const SEED = 0xc0ffee;

test.describe('Energy Sphere — deterministic snapshots @ tier=high', () => {
  for (const stop of TIMES) {
    test(`${stop.name}`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
      });

      await page.goto(
        `/?tier=high&seed=${SEED}&testMode=1`,
        { waitUntil: 'load', timeout: 30_000 },
      );

      // Wait for the EnergySphere to be ready and the loop paused.
      await page.waitForFunction(() => Boolean(window.__energySphereReady), { timeout: 15_000 });

      // Drive the simulation to the target time. Step in small increments so
      // arc spawn/recycle cycles and time-dependent uniforms behave the same
      // as they would under a real RAF loop.
      await page.evaluate(({ targetSeconds }) => {
        const sphere = window.__energySphere;
        if (!sphere) throw new Error('EnergySphere not exposed on window');
        const dt = 1 / 60;
        const steps = Math.max(1, Math.round(targetSeconds / dt));
        for (let i = 1; i <= steps; i++) {
          sphere.tickTo(i * dt);
        }
      }, { targetSeconds: stop.seconds });

      // Give the GPU one extra paint to settle the RT contents.
      await page.waitForTimeout(50);

      const canvas = await page.locator('#canvas-mount canvas');
      await expect(canvas).toBeVisible();

      expect(errors, errors.join('\n')).toHaveLength(0);

      await expect(canvas).toHaveScreenshot(`sphere-${stop.name}.png`);
    });
  }
});
