/**
 * SphereScene — composes ParticleShell, ArcSystem, and Core into a single
 * scene root, manages the camera, and drives per-frame updates.
 *
 * Responsibilities:
 *   - Build the Three.js Scene + Camera
 *   - Instantiate the three subsystems with the current quality config
 *   - Slow rotation of the root group (configurable y/x)
 *   - Optional pointer parallax (tilts the group toward the cursor)
 *   - Honor prefers-reduced-motion: clamp counts, freeze breathing, slow rotation
 *
 * Does NOT own the renderer or post pipeline — those live one layer up in
 * EnergySphere. The scene is rendered via PostPipeline.render() in the
 * outer animation loop.
 */

import {
  Group,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Vector3,
} from 'three';

import { ParticleShell } from './ParticleShell';
import { Core } from './Core';
import { ArcSystem } from './ArcSystem';
import { BLOOM_LAYER } from './layers';
import type { QualityConfig } from '../core/QualityManager';
import type { Disposable, LifecycleRegistry } from '../core/Lifecycle';
import type { RngFn } from '../utils/rng';
import type { Palette, RotationOptions } from '../core/EnergySphere';
import { clamp } from '../utils/math';

const SPHERE_RADIUS = 1.0;
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface SphereSceneOptions {
  config: QualityConfig;
  palette: Palette;
  rotation: RotationOptions;
  reactToPointer: boolean;
  mode: 'full' | 'ambient';
  rng: RngFn;
  registry: LifecycleRegistry;
}

export class SphereScene implements Disposable {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly root: Group;
  readonly particles: ParticleShell;
  readonly core: Core;
  readonly arcs: ArcSystem | null;

  private rotation: RotationOptions;
  private reactToPointer: boolean;
  private readonly reducedMotion: boolean;
  private readonly mode: 'full' | 'ambient';

  /** Pointer parallax target (in normalized device coords -1..1). */
  private readonly pointerTarget = { x: 0, y: 0 };
  private readonly pointerCurrent = { x: 0, y: 0 };

  /** Aspect ratio cached for resize. */
  private aspect = 1;

  private readonly pointerHandler: (e: PointerEvent) => void;
  private readonly leaveHandler: () => void;

  /** Scratch: world rotation of `root` / camera for core billboards. */
  private readonly _rootWorldQ = new Quaternion();
  private readonly _cameraWorldQ = new Quaternion();

  constructor(options: SphereSceneOptions) {
    const { config, palette, rotation, reactToPointer, mode, rng, registry } = options;

    this.rotation = { ...rotation };
    this.reactToPointer = reactToPointer;
    this.mode = mode;
    this.reducedMotion =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia(REDUCED_MOTION_QUERY).matches
        : false;

    this.scene = new Scene();
    this.scene.name = 'EnergySphereScene';

    this.camera = new PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.set(0, 0, 3.6);
    this.camera.lookAt(0, 0, 0);
    this.camera.layers.enable(BLOOM_LAYER);

    this.root = new Group();
    this.root.name = 'SphereRoot';
    this.scene.add(this.root);

    // Apply reduced-motion clamps to the config copy used by subsystems.
    const effectiveCount = this.reducedMotion
      ? Math.min(config.particleCount, 1024)
      : config.particleCount;
    const effectiveArcCount = this.reducedMotion
      ? Math.min(config.arcCount, 2)
      : config.arcCount;
    const effectiveConfig: QualityConfig = {
      ...config,
      particleCount: effectiveCount,
      arcCount: effectiveArcCount,
    };

    this.particles = registry.register(
      new ParticleShell({
        count: effectiveConfig.particleCount,
        radius: SPHERE_RADIUS,
        innerHex: palette.particleInner,
        outerHex: palette.particleOuter,
        rng,
      }),
    );
    this.root.add(this.particles.points);

    if (this.reducedMotion) {
      this.particles.setBreatheAmplitude(0);
    }

    // Keep the core centered so it is always visually obvious.
    // The previous off-center offset matched one reference still, but users
    // read the effect as "missing core" when lightning and particles dominate.
    const coreOffset = new Vector3(0, 0, 0);
    this.core = registry.register(
      new Core({
        hotHex: palette.coreHot,
        midHex: palette.coreMid,
        sphereRadius: SPHERE_RADIUS,
        offset: coreOffset,
      }),
    );
    this.root.add(this.core.group);

    if (this.reducedMotion) {
      this.core.setPulseAmplitude(0);
    }
    this.core.setIntensity(1.35);

    if (mode === 'ambient') {
      this.arcs = null;
    } else {
      const origin = coreOffset.clone().multiplyScalar(SPHERE_RADIUS);
      const arcSystem = registry.register(
        new ArcSystem({
          config: effectiveConfig,
          sphereRadius: SPHERE_RADIUS,
          origin,
          rng,
        }),
      );
      this.root.add(arcSystem.group);
      this.arcs = arcSystem;
    }

    this.pointerHandler = (e: PointerEvent): void => {
      if (!this.reactToPointer) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      this.pointerTarget.x = (e.clientX / w) * 2 - 1;
      this.pointerTarget.y = -((e.clientY / h) * 2 - 1);
    };
    this.leaveHandler = (): void => {
      this.pointerTarget.x = 0;
      this.pointerTarget.y = 0;
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('pointermove', this.pointerHandler, { passive: true });
      window.addEventListener('pointerleave', this.leaveHandler);
    }
  }

  /**
   * Frame the camera given the current viewport.
   */
  resize(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Mark t=0 for the arc system's staggered initial spawns.
   */
  start(now: number): void {
    this.arcs?.start(now);
  }

  /**
   * Per-frame update.
   * @param now — scene-relative elapsed seconds (NOT performance.now())
   * @param dt — delta seconds since the last frame
   */
  update(now: number, dt: number): void {
    const motionScale = this.reducedMotion ? 0.1 : 1.0;
    this.root.rotation.y += this.rotation.y * dt * motionScale;
    this.root.rotation.x += this.rotation.x * dt * motionScale;

    if (this.reactToPointer) {
      const lerp = clamp(dt * 4.0, 0, 1);
      this.pointerCurrent.x += (this.pointerTarget.x - this.pointerCurrent.x) * lerp;
      this.pointerCurrent.y += (this.pointerTarget.y - this.pointerCurrent.y) * lerp;
      const tilt = this.reducedMotion ? 0.02 : 0.12;
      this.root.rotation.y += this.pointerCurrent.x * tilt * dt;
      this.root.rotation.x += -this.pointerCurrent.y * tilt * dt;
    }

    this.arcs?.update(now);

    // Billboard the core planes toward the camera (reliable vs SpriteNodeMaterial).
    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(this._rootWorldQ);
    this.camera.getWorldQuaternion(this._cameraWorldQ);
    this.core.alignBillboard(this._rootWorldQ, this._cameraWorldQ);
  }

  setPalette(palette: Palette): void {
    this.particles.setPalette(palette.particleInner, palette.particleOuter);
    this.core.setPalette(palette.coreHot, palette.coreMid);
    this.arcs?.setPalette(palette.arcCore, palette.arcGlow);
  }

  setRotation(rotation: RotationOptions): void {
    this.rotation = { ...rotation };
  }

  setReactToPointer(value: boolean): void {
    this.reactToPointer = value;
    if (!value) {
      this.pointerTarget.x = 0;
      this.pointerTarget.y = 0;
    }
  }

  dispose(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointermove', this.pointerHandler);
      window.removeEventListener('pointerleave', this.leaveHandler);
    }
    // Geometries/materials owned by ParticleShell/Core/ArcSystem are
    // disposed via the LifecycleRegistry — nothing to do here.
  }
}
