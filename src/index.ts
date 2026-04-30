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
  }
}

async function bootstrap(): Promise<void> {
  const target = document.getElementById('canvas-mount');
  if (!target) {
    console.error('[EnergySphere] #canvas-mount element not found');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const debug = params.has('debug');
  const ambient = params.get('mode') === 'ambient';
  const tierParam = params.get('tier');
  const validTiers = new Set(['low', 'medium', 'high', 'auto']);
  const tier = tierParam && validTiers.has(tierParam) ? (tierParam as 'low' | 'medium' | 'high' | 'auto') : 'auto';

  const sphere = new EnergySphere(target, {
    tier,
    mode: ambient ? 'ambient' : 'full',
    debug,
    onReady: () => {
      if (debug) console.info('[EnergySphere] ready');
    },
    onTierChange: (newTier) => {
      console.info('[EnergySphere] tier ->', newTier);
    },
    onError: (err) => {
      console.error('[EnergySphere] init failed', err);
    },
  });

  if (debug) window.__energySphere = sphere;

  try {
    await sphere.start();
  } catch (err) {
    console.error('[EnergySphere] failed to start', err);
  }

  window.addEventListener('beforeunload', () => sphere.dispose(), { once: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  void bootstrap();
}
