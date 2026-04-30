/**
 * Arc — single lightning bolt instance.
 *
 * Owns 1-3 stacked tube meshes (per quality tier's `arcLayerStack`):
 *   layer 0: thin white-hot core
 *   layer 1: medium blue-violet glow (medium/high tiers only)
 *   layer 2: soft outer halo (high tier only)
 *
 * All three meshes share the same curve points; only the radius/color/opacity
 * differ. We allocate the curve point arrays at construction and mutate them
 * in place during `regenerate()`. Same for the tangent + normal arrays
 * (parallel-transported on regenerate).
 *
 * Static scratch vectors prevent GC pressure inside `regenerate()`. The
 * vectors are SHARED across ALL Arc instances — `regenerate()` is not
 * reentrant, but in practice Arc updates serialize through the per-frame
 * loop in ArcSystem, so this is safe.
 */

import {
  AdditiveBlending,
  Mesh,
  Vector3,
} from 'three';
import { NodeMaterial } from 'three/webgpu';

import {
  arcColorNode,
  arcPositionNode,
  makeArcUniforms,
  type ArcUniforms,
} from '../shaders/arc.tsl';
import { createArcTubeGeometry } from './arcGeometry';
import { BLOOM_LAYER } from './layers';
import { buildPerpFrame } from '../utils/math';
import type { RngFn } from '../utils/rng';
import type { Disposable } from '../core/Lifecycle';

interface ArcLayerSpec {
  colorHex: string;
  opacity: number;
  radius: number;
}

/**
 * Layer specs are indexed by quality tier's arcLayerStack.
 *  stack=1: just the bright white core
 *  stack=2: core + mid-blue
 *  stack=3: core + mid-blue + outer violet halo
 */
const LAYER_SPECS: ArcLayerSpec[] = [
  { colorHex: '#ffffff', opacity: 1.0, radius: 0.008 },
  { colorHex: '#a0e8ff', opacity: 0.6, radius: 0.020 },
  { colorHex: '#5a3fff', opacity: 0.25, radius: 0.045 },
];

const _DIR = new Vector3();
const _PERP1 = new Vector3();
const _PERP2 = new Vector3();
const _HINT = new Vector3();
const _PREV_TAN = new Vector3();
const _CUR_TAN = new Vector3();
const _ROT_AXIS = new Vector3();

export interface ArcSpawnInput {
  /** Local-space origin (typically the core position). */
  start: Vector3;
  /** Local-space target on or near the sphere shell. */
  end: Vector3;
  /** Now (seconds). */
  now: number;
  /** Total lifetime in seconds. */
  lifetime: number;
}

export class Arc implements Disposable {
  readonly meshes: Mesh[] = [];
  readonly uniforms: ArcUniforms[] = [];

  private readonly start = new Vector3();
  private readonly end = new Vector3();
  private birthTime = 0;
  private lifetime = 1;
  private nextJitterAt = 0;
  private jitterInterval = 0.1;
  private alive = false;

  /** Number of segments along the curve. Same for all layers. */
  private readonly numSegments: number;
  private readonly radialSegments: number;

  constructor(numSegments: number, radialSegments: number, layerStack: 1 | 2 | 3) {
    this.numSegments = numSegments;
    this.radialSegments = radialSegments;

    const layers = Math.min(Math.max(layerStack, 1), 3);
    for (let i = 0; i < layers; i++) {
      const spec = LAYER_SPECS[i];
      if (!spec) continue;
      const uniforms = makeArcUniforms(numSegments, spec.colorHex, spec.opacity, spec.radius);
      const material = new NodeMaterial();
      material.transparent = true;
      material.depthWrite = false;
      material.blending = AdditiveBlending;
      material.positionNode = arcPositionNode(uniforms, radialSegments);
      material.colorNode = arcColorNode(uniforms);

      const geometry = createArcTubeGeometry({ numSegments, radialSegments });
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.layers.set(BLOOM_LAYER);
      mesh.visible = false;
      mesh.name = `Arc_layer${i}`;

      this.meshes.push(mesh);
      this.uniforms.push(uniforms);
    }
  }

  get isAlive(): boolean {
    return this.alive;
  }

  /**
   * Runtime palette update:
   * - layer 0 (tight core stroke) uses arcCore
   * - outer glow layers use arcGlow
   */
  setPalette(arcCoreHex: string, arcGlowHex: string): void {
    for (let i = 0; i < this.uniforms.length; i++) {
      const u = this.uniforms[i];
      if (!u) continue;
      u.uColor.value.set(i === 0 ? arcCoreHex : arcGlowHex);
    }
  }

  spawn(input: ArcSpawnInput, rng: RngFn): void {
    this.alive = true;
    this.birthTime = input.now;
    this.lifetime = input.lifetime;
    this.jitterInterval = 0.08 + rng() * 0.07; // 80–150 ms
    this.nextJitterAt = input.now + this.jitterInterval;
    this.start.copy(input.start);
    this.end.copy(input.end);
    this.regenerate(rng);
    for (const m of this.meshes) m.visible = true;
  }

  recycle(): void {
    this.alive = false;
    for (const m of this.meshes) m.visible = false;
    for (const u of this.uniforms) u.uLifeT.value = 0;
  }

  /**
   * Per-frame update. Returns true if the arc was recycled this frame.
   */
  update(now: number, rng: RngFn): boolean {
    if (!this.alive) return false;
    const t = (now - this.birthTime) / this.lifetime;
    if (t >= 1.0) {
      this.recycle();
      return true;
    }
    if (now >= this.nextJitterAt) {
      this.regenerate(rng);
      this.nextJitterAt = now + this.jitterInterval;
    }
    for (const u of this.uniforms) u.uLifeT.value = t;
    return false;
  }

  /**
   * Recompute the curve sample positions, tangents, and normals.
   * Mutates the existing Vector3 instances in each ArcUniforms — the
   * uniformArray nodes pick up changes automatically because three.js
   * marks uniform-array buffers dirty on every render frame.
   */
  private regenerate(rng: RngFn): void {
    const N = this.numSegments;
    const dist = this.start.distanceTo(this.end);
    const jitterScale = 0.15 * dist;

    _DIR.copy(this.end).sub(this.start);
    if (_DIR.lengthSq() < 1e-8) {
      _DIR.set(0, 1, 0);
    } else {
      _DIR.normalize();
    }

    _HINT.set(rng() - 0.5, rng() - 0.5, rng() - 0.5);
    if (_HINT.lengthSq() < 1e-8) _HINT.set(1, 0, 0);
    _HINT.normalize();
    buildPerpFrame(_DIR, _HINT, _PERP1, _PERP2);

    // First pass: write jittered curve sample positions into uniforms[0]
    // (all layers share the same path, so we'll copy from layer 0 below).
    const u0 = this.uniforms[0];
    if (!u0) return;
    const points = u0.curvePoints;

    for (let i = 0; i <= N; i++) {
      const p = points[i];
      if (!p) continue;
      const t = i / N;
      // base = lerp(start, end, t)
      p.lerpVectors(this.start, this.end, t);
      // bell-curve falloff at endpoints — 0 at i=0 and i=N, max in the middle
      const mag = Math.sin(t * Math.PI) * jitterScale;
      const angle = rng() * Math.PI * 2;
      const r = rng() * mag;
      const cx = Math.cos(angle);
      const cy = Math.sin(angle);
      p.x += (_PERP1.x * cx + _PERP2.x * cy) * r;
      p.y += (_PERP1.y * cx + _PERP2.y * cy) * r;
      p.z += (_PERP1.z * cx + _PERP2.z * cy) * r;
    }

    // Pin endpoints exactly so the arc visibly anchors at start/end.
    points[0]?.copy(this.start);
    points[N]?.copy(this.end);

    // Second pass: tangents (central differences with one-sided ends).
    const tangents = u0.tangents;
    for (let i = 0; i <= N; i++) {
      const t = tangents[i];
      if (!t) continue;
      if (i === 0) {
        const a = points[0]!;
        const b = points[1] ?? points[0]!;
        t.subVectors(b, a);
      } else if (i === N) {
        const a = points[N - 1] ?? points[N]!;
        const b = points[N]!;
        t.subVectors(b, a);
      } else {
        const a = points[i - 1]!;
        const b = points[i + 1]!;
        t.subVectors(b, a);
      }
      if (t.lengthSq() < 1e-8) {
        // degenerate; fall back to a stable axis
        t.set(1, 0, 0);
      }
      t.normalize();
    }

    // Third pass: parallel-transport normals.
    // Initialize normal[0] from the first tangent + a stable hint.
    const normals = u0.normals;
    {
      const t0 = tangents[0]!;
      _HINT.set(0, 1, 0);
      if (Math.abs(t0.dot(_HINT)) > 0.95) _HINT.set(1, 0, 0);
      // n = normalize(hint - t * dot(hint, t))
      const d = t0.dot(_HINT);
      const n0 = normals[0];
      if (n0) {
        n0.copy(_HINT).sub(_CUR_TAN.copy(t0).multiplyScalar(d)).normalize();
      }
    }
    // Propagate via Rodrigues rotation around (T_prev x T_cur).
    for (let i = 1; i <= N; i++) {
      const tPrev = tangents[i - 1]!;
      const tCur = tangents[i]!;
      const nPrev = normals[i - 1]!;
      const nCur = normals[i]!;
      _PREV_TAN.copy(tPrev);
      _CUR_TAN.copy(tCur);
      _ROT_AXIS.crossVectors(_PREV_TAN, _CUR_TAN);
      const sinTheta = _ROT_AXIS.length();
      if (sinTheta < 1e-6) {
        // Tangents nearly parallel — copy the previous normal
        nCur.copy(nPrev);
        continue;
      }
      _ROT_AXIS.divideScalar(sinTheta);
      const cosTheta = Math.min(1, Math.max(-1, _PREV_TAN.dot(_CUR_TAN)));
      // Rodrigues:  n' = n*cos + (k x n)*sin + k*(k.n)*(1-cos)
      const k = _ROT_AXIS;
      const dotKN = k.dot(nPrev);
      // cross(k, n)
      const kx = k.y * nPrev.z - k.z * nPrev.y;
      const ky = k.z * nPrev.x - k.x * nPrev.z;
      const kz = k.x * nPrev.y - k.y * nPrev.x;
      const nx = nPrev.x * cosTheta + kx * sinTheta + k.x * dotKN * (1 - cosTheta);
      const ny = nPrev.y * cosTheta + ky * sinTheta + k.y * dotKN * (1 - cosTheta);
      const nz = nPrev.z * cosTheta + kz * sinTheta + k.z * dotKN * (1 - cosTheta);
      nCur.set(nx, ny, nz).normalize();
      // Re-orthogonalize against current tangent (numerical stability)
      const dotCur = nCur.dot(tCur);
      if (Math.abs(dotCur) > 1e-3) {
        nCur.x -= tCur.x * dotCur;
        nCur.y -= tCur.y * dotCur;
        nCur.z -= tCur.z * dotCur;
        nCur.normalize();
      }
    }

    // Mirror layer 0's curve/tangent/normal arrays into the additional
    // layers. Each layer has its own ArcUniforms (and thus its own
    // uniformArray buffer), so we copy values element-wise.
    for (let li = 1; li < this.uniforms.length; li++) {
      const u = this.uniforms[li];
      if (!u) continue;
      for (let i = 0; i <= N; i++) {
        u.curvePoints[i]?.copy(points[i]!);
        u.tangents[i]?.copy(tangents[i]!);
        u.normals[i]?.copy(normals[i]!);
      }
    }
  }

  dispose(): void {
    for (const m of this.meshes) {
      m.geometry.dispose();
      const mat = m.material as NodeMaterial;
      mat.dispose();
    }
    this.meshes.length = 0;
    this.uniforms.length = 0;
  }
}
