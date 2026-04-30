/**
 * Math helpers + scratch vector pool.
 *
 * Pre-allocated `Vector3` scratch slots used for inner-loop math that needs
 * a temporary vector — replaces `new Vector3()` calls inside hot paths
 * (arc regenerate, particle update). Each consumer should `claim()` the
 * slots it needs at construction and never inside the loop.
 */

import { Vector3 } from 'three';

export const SPHERE_RADIUS = 1.0;

/** Linear interpolation. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Clamp x to [min, max]. */
export function clamp(x: number, min: number, max: number): number {
  if (x < min) return min;
  if (x > max) return max;
  return x;
}

/** Smoothstep. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Build a stable orthonormal basis from a unit `dir` plus a "random" hint
 * vector. Returns perp1 and perp2 such that (dir, perp1, perp2) is a
 * right-handed orthonormal frame. `hint` only needs to be non-collinear
 * with `dir`; the result is still deterministic.
 *
 * Used by ArcSystem to extrude jitter perpendicular to the arc's primary
 * axis. Mutates the provided `perp1` and `perp2` in place.
 */
export function buildPerpFrame(
  dir: Vector3,
  hint: Vector3,
  perp1: Vector3,
  perp2: Vector3,
): void {
  perp1.crossVectors(dir, hint);
  if (perp1.lengthSq() < 1e-6) {
    // hint was collinear; pick any other axis
    if (Math.abs(dir.x) < 0.9) perp1.crossVectors(dir, _UNIT_X);
    else perp1.crossVectors(dir, _UNIT_Y);
  }
  perp1.normalize();
  perp2.crossVectors(dir, perp1).normalize();
}

const _UNIT_X = new Vector3(1, 0, 0);
const _UNIT_Y = new Vector3(0, 1, 0);
