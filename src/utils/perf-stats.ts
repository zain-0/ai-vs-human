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
  const stats = new Stats({ trackGPU: true, logsPerSecond: 20 });
  // stats-gl exposes init() to wire up GPU timing on supported backends.
  const maybeInit = (stats as unknown as { init?: (r: WebGPURenderer) => void }).init;
  maybeInit?.call(stats, renderer);
  parent.appendChild(stats.dom);
  return {
    dom: stats.dom,
    begin: () => stats.begin(),
    end: () => stats.end(),
    update: () => stats.update(),
    dispose: () => stats.dom.parentNode?.removeChild(stats.dom),
  };
}
