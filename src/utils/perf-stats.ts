/**
 * stats-gl wrapper. Only imported dynamically when `?debug=1`.
 *
 * Keeping this in its own file lets the main bundle truly tree-shake
 * stats-gl out — `perf.ts` is the import boundary.
 */

import Stats from 'stats-gl';
import type { WebGPURenderer } from 'three/webgpu';

export interface StatsHandle {
  dom: HTMLElement;
  begin(): void;
  end(): void;
  update(): void;
  dispose(): void;
}

export function createStats(renderer: WebGPURenderer, parent: HTMLElement): StatsHandle {
  // GPU timing enables Three's backend.trackTimestamp + timestamp queries. Our RAF
  // loop never calls renderer.resolveTimestampsAsync(), which can stall or wedge
  // WebGPU/WebGL-fallback on some drivers — keep CPU/FPS panels only.
  const stats = new Stats({ trackGPU: false, logsPerSecond: 20 });
  const maybeInit = (stats as unknown as { init?: (r: WebGPURenderer) => void }).init;
  void Promise.resolve(maybeInit?.call(stats, renderer)).catch((e: unknown) =>
    console.warn('[perf] stats-gl init rejected', e),
  );
  parent.appendChild(stats.dom);
  return {
    dom: stats.dom,
    begin: () => stats.begin(),
    end: () => stats.end(),
    update: () => stats.update(),
    dispose: () => stats.dom.parentNode?.removeChild(stats.dom),
  };
}
