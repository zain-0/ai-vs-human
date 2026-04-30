/**
 * Performance instrumentation: cheap parts.
 *
 * Anything in this module is safe to import statically — no heavy
 * dependencies. The stats-gl wrapper (which pulls in the WebGL profiler) is
 * isolated in `perf-stats.ts` and is dynamic-imported only when `?debug=1`.
 */

import type { WebGPURenderer } from 'three/webgpu';
import type { StatsHandle } from './perf-stats';

export type { StatsHandle } from './perf-stats';

export interface RendererSnapshot {
  drawCalls: number;
  triangles: number;
  points: number;
  geometries: number;
  textures: number;
}

export function snapshotRenderer(renderer: WebGPURenderer): RendererSnapshot {
  const info = (renderer as unknown as {
    info: {
      render: { calls: number; triangles: number; points: number };
      memory: { geometries: number; textures: number };
    };
  }).info;
  return {
    drawCalls: info.render.calls,
    triangles: info.render.triangles,
    points: info.render.points,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
  };
}

/**
 * Dynamically load the stats-gl overlay and attach it. Returns null if the
 * module fails to load (e.g. running in an environment without DOM access).
 */
export async function attachStats(
  renderer: WebGPURenderer,
  parent: HTMLElement = document.body,
): Promise<StatsHandle | null> {
  try {
    const mod = await import('./perf-stats');
    try {
      return mod.createStats(renderer, parent);
    } catch (e) {
      console.warn('[perf] stats-gl attach failed', e);
      return null;
    }
  } catch (e) {
    console.warn('[perf] failed to load stats-gl', e);
    return null;
  }
}
