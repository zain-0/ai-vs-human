/**
 * EnergySphere — public API.
 *
 * Constructs the renderer, scene, post pipeline, and animation loop. All
 * resources flow through a LifecycleRegistry so dispose() is one-shot
 * deterministic teardown.
 *
 * Lifecycle:
 *   1. constructor(target, options) — sync. Stores options, creates registry.
 *   2. await start() — async. Bootstraps WebGPU, builds the scene + post,
 *      attaches resize/visibility listeners, starts RAF loop, fires onReady.
 *   3. setTier(tier) — rebuild the scene with a different config (cheap;
 *      rebuilds particles/arcs from scratch, tears down the old ones).
 *   4. dispose() — cancel RAF, disposeAll on registry, remove the canvas.
 *
 * Runtime adaptive downgrade is wired via QualitySampler — if the median
 * frame time stays above 1.5x target for 2s, the tier auto-drops one step
 * and onTierChange fires.
 */

import { Clock } from 'three';

import { createRenderer, type RendererBundle, resizeRenderer } from './Renderer';
import {
  LifecycleRegistry,
  VisibilityController,
  type Disposable,
} from './Lifecycle';
import {
  resolveTier,
  QualitySampler,
  type Tier,
  type QualityConfig,
} from './QualityManager';
import { SphereScene } from '../scene/SphereScene';
import { PostPipeline } from '../post/PostPipeline';
import { createRng, mulberry32, type RngFn } from '../utils/rng';
import { attachStats, snapshotRenderer, type StatsHandle } from '../utils/perf';

export type Mode = 'full' | 'ambient';
export type TierOption = Tier | 'auto';

export interface Palette {
  particleInner: string;
  particleOuter: string;
  coreHot: string;
  coreMid: string;
  arcCore: string;
  arcGlow: string;
}

export interface RotationOptions {
  x: number;
  y: number;
}

export interface EnergySphereOptions {
  tier?: TierOption;
  mode?: Mode;
  palette?: Partial<Palette>;
  rotation?: Partial<RotationOptions>;
  reactToPointer?: boolean;
  debug?: boolean;
  /** Override the seeded RNG. If omitted, dev gets mulberry32(0xc0ffee), prod gets Math.random. */
  rngSeed?: number;
  onReady?: () => void;
  onTierChange?: (tier: Tier) => void;
  onError?: (error: unknown) => void;
}

export const DEFAULT_PALETTE: Palette = {
  particleInner: '#00d4ff',
  particleOuter: '#6a3fff',
  coreHot: '#ffffff',
  coreMid: '#ff5ce0',
  arcCore: '#ffffff',
  arcGlow: '#5a3fff',
};

export const DEFAULT_ROTATION: RotationOptions = {
  x: 0.0,
  y: 0.05,
};

export class EnergySphere {
  private readonly target: HTMLElement;
  private readonly options: Required<
    Pick<EnergySphereOptions, 'mode' | 'reactToPointer' | 'debug'>
  > & {
    tier: TierOption;
    palette: Palette;
    rotation: RotationOptions;
    rngSeed: number | undefined;
    onReady: (() => void) | undefined;
    onTierChange: ((tier: Tier) => void) | undefined;
    onError: ((error: unknown) => void) | undefined;
  };

  private canvas: HTMLCanvasElement | null = null;
  private bundle: RendererBundle | null = null;
  private registry = new LifecycleRegistry();
  private visibility: VisibilityController | null = null;
  private scene: SphereScene | null = null;
  private post: PostPipeline | null = null;
  private clock = new Clock(false);
  private rafId = 0;
  private resizeObserver: ResizeObserver | null = null;
  private cfg: QualityConfig | null = null;
  private sampler: QualitySampler | null = null;
  private stats: StatsHandle | null = null;
  private startedAt = 0;
  private lastFrameAt = 0;
  private lastDiagAt = 0;
  private rng: RngFn = Math.random;
  private disposed = false;
  private lastTickSeconds: number | null = null;

  constructor(target: HTMLElement, options: EnergySphereOptions = {}) {
    this.target = target;
    this.options = {
      tier: options.tier ?? 'auto',
      mode: options.mode ?? 'full',
      reactToPointer: options.reactToPointer ?? true,
      debug: options.debug ?? false,
      palette: { ...DEFAULT_PALETTE, ...(options.palette ?? {}) },
      rotation: { ...DEFAULT_ROTATION, ...(options.rotation ?? {}) },
      rngSeed: options.rngSeed,
      onReady: options.onReady,
      onTierChange: options.onTierChange,
      onError: options.onError,
    };
  }

  async start(): Promise<void> {
    if (this.disposed) {
      throw new Error('EnergySphere has been disposed');
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.style.display = 'block';
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      this.target.appendChild(canvas);
      this.canvas = canvas;

      const bundle = await createRenderer(canvas, {
        onContextLost: () => {
          console.warn('[EnergySphere] context lost — frames suspended');
        },
        onContextRestored: () => {
          if (this.disposed) return;
          this.rebuild();
        },
      });
      this.registry.register({ dispose: bundle.dispose });
      this.registry.register(bundle.renderer as unknown as Disposable);
      this.bundle = bundle;

      this.cfg = resolveTier(this.options.tier, { isWebGPU: bundle.isWebGPU });
      this.rng = this.makeRng();

      const { width, height } = this.measure();
      resizeRenderer(bundle.renderer, width, height);

      this.scene = new SphereScene({
        config: this.cfg,
        palette: this.options.palette,
        rotation: this.options.rotation,
        reactToPointer: this.options.reactToPointer,
        mode: this.options.mode,
        rng: this.rng,
        registry: this.registry,
      });
      this.scene.resize(width, height);

      this.post = this.registry.register(
        new PostPipeline(bundle.renderer, this.scene.scene, this.scene.camera, this.cfg),
      );

      this.visibility = this.registry.register(new VisibilityController());

      this.attachResize();
      this.sampler = new QualitySampler(this.cfg.tier, (newTier) => this.handleTierDowngrade(newTier));

      if (this.options.debug) {
        const stats = await attachStats(bundle.renderer, this.target);
        if (stats) {
          this.stats = stats;
          this.registry.register(stats as unknown as Disposable);
        }
      }

      this.clock.start();
      this.startedAt = this.clock.getElapsedTime();
      this.lastFrameAt = performance.now();
      this.lastDiagAt = this.lastFrameAt;
      this.scene.start(this.startedAt);

      this.loop = this.loop.bind(this);
      this.rafId = requestAnimationFrame(this.loop);

      this.options.onReady?.();
    } catch (e) {
      this.options.onError?.(e);
      throw e;
    }
  }

  setTier(tier: Tier): void {
    if (this.disposed || !this.bundle) return;
    this.options.tier = tier;
    this.rebuild();
  }

  setPalette(palette: Partial<Palette>): void {
    this.options.palette = { ...this.options.palette, ...palette };
    this.scene?.setPalette(this.options.palette);
  }

  setRotation(rotation: Partial<RotationOptions>): void {
    this.options.rotation = { ...this.options.rotation, ...rotation };
    this.scene?.setRotation(this.options.rotation);
  }

  setReactToPointer(value: boolean): void {
    this.options.reactToPointer = value;
    this.scene?.setReactToPointer(value);
  }

  /**
   * Pause the auto-driven render loop. The renderer/scene remain alive — call
   * `tickTo()` to drive frames manually, or `resume()` to restart the loop.
   * Used by Playwright visual regression to snapshot deterministic frames.
   */
  pause(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  /** Resume the RAF-driven loop after a pause(). */
  resume(): void {
    if (this.disposed || this.rafId !== 0) return;
    this.lastFrameAt = performance.now();
    this.rafId = requestAnimationFrame(this.loop.bind(this));
  }

  /**
   * Render a single frame at the given simulated time-since-start (seconds).
   * Bypasses the visibility/sampler logic — purely for deterministic testing
   * with a paused loop.
   */
  tickTo(elapsedSeconds: number): void {
    if (!this.bundle || !this.scene || !this.cfg) return;
    const dt = Math.max(0, elapsedSeconds - (this.lastTickSeconds ?? 0));
    this.lastTickSeconds = elapsedSeconds;
    this.bundle.renderer.info.reset();
    this.scene.update(elapsedSeconds, dt);
    if (this.post) {
      this.post.render();
    } else {
      this.bundle.renderer.render(this.scene.scene, this.scene.camera);
    }
  }

  /** Tune bloom intensity at runtime (dev overlay / a11y hooks). */
  setBloomStrength(value: number): void {
    if (!this.post || !this.cfg) return;
    this.post.setBloomParams(value, this.cfg.bloomRadius, this.cfg.bloomThreshold);
    this.cfg.bloomStrength = value;
  }

  setBloomRadius(value: number): void {
    if (!this.post || !this.cfg) return;
    this.post.setBloomParams(this.cfg.bloomStrength, value, this.cfg.bloomThreshold);
    this.cfg.bloomRadius = value;
  }

  setBloomThreshold(value: number): void {
    if (!this.post || !this.cfg) return;
    this.post.setBloomParams(this.cfg.bloomStrength, this.cfg.bloomRadius, value);
    this.cfg.bloomThreshold = value;
  }

  setChromaticStrength(value: number): void {
    this.post?.setChromaticStrength(value);
  }

  setGrainIntensity(value: number): void {
    this.post?.setGrainIntensity(value);
  }

  /** Read-only snapshot of the renderer info — useful for dev overlays. */
  getRendererInfo(): ReturnType<typeof snapshotRenderer> | null {
    if (!this.bundle) return null;
    return snapshotRenderer(this.bundle.renderer);
  }

  /** Read-only access to the resolved quality config (palette, tier, bloom params). */
  getConfig(): Readonly<QualityConfig> | null {
    return this.cfg;
  }

  /** Backend snapshot: 'webgpu' | 'webgl2' | null until start() resolves. */
  getBackend(): 'webgpu' | 'webgl2' | null {
    if (!this.bundle) return null;
    return this.bundle.isWebGPU ? 'webgpu' : 'webgl2';
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.detachResize();
    this.registry.disposeAll();
    if (this.canvas?.parentElement) {
      this.canvas.parentElement.removeChild(this.canvas);
    }
    this.canvas = null;
    this.bundle = null;
    this.scene = null;
    this.post = null;
    this.visibility = null;
    this.sampler = null;
    this.stats = null;
  }

  // ------- internals -------

  private makeRng(): RngFn {
    if (this.options.rngSeed !== undefined) return mulberry32(this.options.rngSeed);
    return createRng();
  }

  private measure(): { width: number; height: number } {
    const rect = this.target.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    return { width, height };
  }

  private attachResize(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.target);
  }

  private detachResize(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  private handleResize(): void {
    if (!this.bundle || !this.scene || !this.cfg) return;
    const { width, height } = this.measure();
    resizeRenderer(this.bundle.renderer, width, height);
    this.scene.resize(width, height);
    this.post?.resize(width, height, this.cfg);
  }

  private handleTierDowngrade(newTier: Tier): void {
    if (this.disposed) return;
    console.info(`[EnergySphere] auto-downgrade -> ${newTier}`);
    this.options.tier = newTier;
    this.rebuild();
    this.options.onTierChange?.(newTier);
  }

  /**
   * Tear down the scene + post and rebuild with the current config.
   * Renderer + canvas are preserved; the loop continues uninterrupted.
   */
  private rebuild(): void {
    if (!this.bundle) return;
    // Dispose only scene-level resources; leave renderer/canvas listeners alone.
    if (this.scene) this.scene.dispose();
    this.scene = null;
    if (this.post) this.post.dispose();
    this.post = null;

    // Re-create the registry minus the renderer entries. Simpler: dispose
    // everything and let the renderer get re-registered below.
    this.registry.disposeAll();
    this.registry = new LifecycleRegistry();
    this.registry.register({ dispose: this.bundle.dispose });
    this.registry.register(this.bundle.renderer as unknown as Disposable);
    if (this.visibility) this.registry.register(this.visibility);
    if (this.stats) this.registry.register(this.stats);

    this.cfg = resolveTier(this.options.tier, { isWebGPU: this.bundle.isWebGPU });
    this.rng = this.makeRng();
    const { width, height } = this.measure();
    this.scene = new SphereScene({
      config: this.cfg,
      palette: this.options.palette,
      rotation: this.options.rotation,
      reactToPointer: this.options.reactToPointer,
      mode: this.options.mode,
      rng: this.rng,
      registry: this.registry,
    });
    this.scene.resize(width, height);
    this.post = this.registry.register(
      new PostPipeline(this.bundle.renderer, this.scene.scene, this.scene.camera, this.cfg),
    );
    if (this.sampler) this.sampler.setTier(this.cfg.tier);
    this.scene.start(this.clock.getElapsedTime());
  }

  private loop(): void {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.bundle || !this.scene || !this.cfg) return;

    if (this.visibility?.paused) {
      // Skip render entirely while hidden.
      this.lastFrameAt = performance.now();
      return;
    }

    const justResumed = this.visibility?.consumeResume() ?? false;
    if (justResumed) {
      // Discard accumulated delta to avoid a giant first-frame jump.
      this.clock.getDelta();
      this.lastFrameAt = performance.now();
    }

    const dt = this.clock.getDelta();
    const now = this.clock.getElapsedTime();
    const tNow = performance.now();
    const frameMs = tNow - this.lastFrameAt;
    this.lastFrameAt = tNow;

    this.stats?.begin();
    // Reset renderer.info per frame. The auto-reset only fires when using
    // renderer.setAnimationLoop, but we drive our own RAF so we'd otherwise
    // see monotonically growing draw-call totals — useless for budget
    // tracking and outright wrong for the dev GUI's per-frame display.
    this.bundle.renderer.info.reset();
    this.scene.update(now, dt);
    if (this.post) {
      this.post.render();
    } else {
      this.bundle.renderer.render(this.scene.scene, this.scene.camera);
    }
    this.stats?.end();
    this.stats?.update();

    this.sampler?.sample(frameMs, tNow);
  }
}
