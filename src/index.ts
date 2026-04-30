/**
 * Energy Sphere — entry point.
 *
 * Mounts the EnergySphere instance to #canvas-mount on DOMContentLoaded.
 * The actual EnergySphere class lives in core/EnergySphere.ts; this file
 * is intentionally tiny so the host page contract stays obvious.
 */

import { EnergySphere } from './core/EnergySphere';

declare global {
  interface Window {
    __energySphere?: EnergySphere;
    /** Set when ?testMode=1: signals visual-regression tests that the loop
     * is paused and frames must be driven manually via tickTo. */
    __energySphereReady?: true;
  }
}

async function bootstrap(): Promise<void> {
  const target = document.getElementById('canvas-mount');
  if (!target) {
    console.error('[EnergySphere] #canvas-mount element not found');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  /** True for ?debug, ?debug=1, ?debug=true; false for ?debug=0 / false / no */
  const debugRaw = params.get('debug');
  const debug =
    debugRaw !== null &&
    debugRaw !== '0' &&
    debugRaw.toLowerCase() !== 'false' &&
    debugRaw.toLowerCase() !== 'no';
  const ambient = params.get('mode') === 'ambient';
  const tierParam = params.get('tier');
  const validTiers = new Set(['low', 'medium', 'high', 'auto']);
  const tier =
    tierParam && validTiers.has(tierParam)
      ? (tierParam as 'low' | 'medium' | 'high' | 'auto')
      : 'auto';

  // Test-mode: ?testMode=1 pauses the RAF loop after first ready and
  // exposes the EnergySphere instance on window so Playwright can drive
  // tickTo(t) for pixel-stable snapshots. ?seed=<int> forces a seeded RNG
  // even in production builds (mulberry32 is identical across processes).
  const testMode = params.has('testMode');
  const seedParam = params.get('seed');
  const rngSeed = seedParam !== null ? Number.parseInt(seedParam, 10) : undefined;

  const sphere = new EnergySphere(target, {
    tier,
    mode: ambient ? 'ambient' : 'full',
    debug,
    rngSeed: Number.isFinite(rngSeed) ? rngSeed : undefined,
    onReady: () => {
      // Fades out the CSS boot background so the canvas is the sole visible
      // layer once the first WebGL frame is painted.
      document.body.classList.add('booted');
      if (testMode) {
        sphere.pause();
        // Render one default frame at t=0 so the canvas isn't blank if a
        // test forgets to call tickTo().
        sphere.tickTo(0);
        window.__energySphereReady = true;
      }
      if (debug) console.info('[EnergySphere] ready');
    },
    onTierChange: (newTier) => {
      console.info('[EnergySphere] tier ->', newTier);
    },
    onError: (err) => {
      console.error('[EnergySphere] init failed', err);
    },
  });

  // Always expose the sphere instance globally. This is documented public
  // surface for embedders, perf tooling, and the ?debug GUI. Keeping it
  // unconditional avoids the recurring "why is __energySphere undefined?"
  // foot-gun for anyone integrating with the standalone demo.
  window.__energySphere = sphere;

  try {
    await sphere.start();
  } catch (err) {
    console.error('[EnergySphere] failed to start', err);
  }

  if (debug) {
    // Dynamic import keeps lil-gui out of the production bundle (and out of
    // the eager critical path). The chunk loads in parallel with first frame.
    void import('./dev/debugGui')
      .then(({ attachDebugGui }) => {
        const handle = attachDebugGui(sphere);
        window.addEventListener('beforeunload', () => handle.dispose(), { once: true });
      })
      .catch((err) => console.warn('[EnergySphere] debug GUI failed to load', err));
  }

  window.addEventListener('beforeunload', () => sphere.dispose(), { once: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  void bootstrap();
}
