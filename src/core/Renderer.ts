/**
 * Renderer bootstrap.
 *
 * Creates a WebGPURenderer with WebGL2 fallback and waits for `init()` to
 * complete (mandatory for WebGPURenderer; the WebGL2 backend honors the same
 * promise contract for symmetry). Configures DPR clamp, tone mapping, output
 * color space, and context-loss listeners.
 *
 * In r184, the canonical post-processing path is `RenderPipeline` (TSL node
 * graph). The legacy `EffectComposer` is WebGL-only and is intentionally not
 * used here. See PostPipeline.ts for the composition graph.
 */

import { ACESFilmicToneMapping, SRGBColorSpace } from 'three';
import { WebGPURenderer } from 'three/webgpu';

export interface RendererBundle {
  renderer: WebGPURenderer;
  isWebGPU: boolean;
  isWebGL: boolean;
  dpr: number;
  /** Detach listeners installed by createRenderer. */
  dispose(): void;
}

export interface RendererOptions {
  /** Force WebGL2 fallback regardless of WebGPU availability (debug). */
  forceWebGL?: boolean;
  /** Hard cap on pixel ratio. Default 2 (4K screens cap to 2x). */
  dprCap?: number;
  /** Reinit handler for context-loss recovery. */
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

interface BackendFlags {
  isWebGPUBackend?: boolean;
  isWebGLBackend?: boolean;
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions = {},
): Promise<RendererBundle> {
  const { forceWebGL = false, dprCap = 2, onContextLost, onContextRestored } = options;

  const renderer = new WebGPURenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    depth: true,
    forceWebGL,
  });

  await renderer.init();

  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;

  const backend = renderer.backend as unknown as BackendFlags;
  const isWebGPU = backend?.isWebGPUBackend === true;
  const isWebGL = backend?.isWebGLBackend === true;

  const onLost = (e: Event): void => {
    e.preventDefault();
    console.warn('[EnergySphere] context lost');
    onContextLost?.();
  };

  const onRestored = (): void => {
    console.info('[EnergySphere] context restored');
    onContextRestored?.();
  };

  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  const dispose = (): void => {
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
  };

  return { renderer, isWebGPU, isWebGL, dpr, dispose };
}

export function resizeRenderer(
  renderer: WebGPURenderer,
  width: number,
  height: number,
): void {
  renderer.setSize(width, height, false);
}
