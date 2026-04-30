/**
 * ArcSystem — pool manager for N arcs.
 *
 * Pool size = config.arcCount. We never allocate a new Arc after construction.
 * On each frame, dead arcs are respawned at a new random target on the
 * sphere shell with a fresh lifetime. Initial spawns are staggered so the
 * arcs don't all flicker in sync at t=0.
 *
 * The seeded RNG ensures dev/test snapshots are deterministic; in production
 * the EnergySphere wires Math.random instead so visitors see organic variation.
 */

import { Group, Object3D, Vector3 } from 'three';

import { Arc } from './Arc';
import { randomPointOnSphere } from '../utils/fibonacci';
import type { RngFn } from '../utils/rng';
import { range } from '../utils/rng';
import type { QualityConfig } from '../core/QualityManager';
import type { Disposable } from '../core/Lifecycle';

export interface ArcSystemOptions {
  config: QualityConfig;
  /** Sphere shell radius — arc endpoints land just inside this radius. */
  sphereRadius: number;
  /** Local origin of arcs (typically the core position). */
  origin: Vector3;
  rng: RngFn;
  /** Fraction of sphere radius where arc tips terminate (0..1). */
  endpointShellFactor?: number;
  /** Lifetime range in seconds, [min, max]. */
  lifetimeRange?: [number, number];
}

export class ArcSystem implements Disposable {
  readonly group: Group;
  readonly pool: Arc[];
  private readonly rng: RngFn;
  private readonly origin: Vector3;
  private readonly sphereRadius: number;
  private readonly endpointShell: number;
  private readonly lifetimeRange: [number, number];
  /** Reusable scratch for endpoint picking. */
  private readonly _endTuple: [number, number, number] = [0, 0, 0];
  private readonly _endVec = new Vector3();
  /** Time at which each pool slot becomes eligible for first spawn. */
  private readonly initialDelays: Float32Array;
  private startedAt = 0;
  private startCalled = false;

  constructor(options: ArcSystemOptions) {
    const {
      config,
      sphereRadius,
      origin,
      rng,
      endpointShellFactor = 0.95,
      lifetimeRange = [0.4, 1.0],
    } = options;

    this.rng = rng;
    this.origin = origin.clone();
    this.sphereRadius = sphereRadius;
    this.endpointShell = endpointShellFactor;
    this.lifetimeRange = lifetimeRange;

    this.group = new Group();
    this.group.name = 'ArcSystem';

    this.pool = [];
    this.initialDelays = new Float32Array(config.arcCount);
    for (let i = 0; i < config.arcCount; i++) {
      const arc = new Arc(config.arcSegments, 6, config.arcLayerStack);
      this.pool.push(arc);
      for (const m of arc.meshes) this.group.add(m as Object3D);
      this.initialDelays[i] = i * 0.08; // stagger by 80ms per arc
    }
  }

  /** Mark t=0 for the staggered initial spawns. */
  start(now: number): void {
    this.startedAt = now;
    this.startCalled = true;
  }

  /**
   * Per-frame update. Spawns/respawns/recycles arcs as needed.
   * `now` is the scene's elapsed time in seconds (NOT performance.now()).
   */
  update(now: number): void {
    if (!this.startCalled) return;
    const elapsed = now - this.startedAt;
    for (let i = 0; i < this.pool.length; i++) {
      const arc = this.pool[i];
      if (!arc) continue;
      if (!arc.isAlive) {
        const delay = this.initialDelays[i] ?? 0;
        if (elapsed < delay) continue;
        this.spawnArc(arc, now);
      } else {
        arc.update(now, this.rng);
      }
    }
  }

  /** Replace the seeded RNG (e.g. on tier change to refresh state). */
  setRng(rng: RngFn): void {
    (this as unknown as { rng: RngFn }).rng = rng;
  }

  /** Apply arc palette colors to all pooled arc layers. */
  setPalette(arcCoreHex: string, arcGlowHex: string): void {
    for (const arc of this.pool) {
      arc.setPalette(arcCoreHex, arcGlowHex);
    }
  }

  private spawnArc(arc: Arc, now: number): void {
    randomPointOnSphere(this.rng, this.sphereRadius * this.endpointShell, this._endTuple);
    this._endVec
      .set(this._endTuple[0], this._endTuple[1], this._endTuple[2])
      .add(this.origin);
    const lifetime = range(this.rng, this.lifetimeRange[0], this.lifetimeRange[1]);
    arc.spawn({ start: this.origin, end: this._endVec, now, lifetime }, this.rng);
  }

  dispose(): void {
    for (const arc of this.pool) arc.dispose();
    this.pool.length = 0;
  }
}

