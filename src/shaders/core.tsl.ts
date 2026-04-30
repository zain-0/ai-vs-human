/**
 * Core sprite — TSL shader graph.
 *
 * Renders a soft radial gradient with three color stops:
 *   center (white-hot) → mid (pink/violet) → edge (transparent)
 *
 * Modulated by a slow pulse so the core "breathes". Driven by `time` and
 * `uPulseAmp` so reduced-motion mode can freeze it.
 *
 * Used with a unit `PlaneGeometry` mesh; CPU-side billboarding keeps the quad
 * facing the camera while Points/Arcs stay unchanged.
 */

import { Fn, time, uv } from 'three/tsl';
import { Color } from 'three';

import {
  cos,
  float,
  length,
  mix,
  pow,
  saturate,
  smoothstep,
  unifColor,
  unifFloat,
  vec3,
  vec4,
  type TslNode,
  type TslUniform,
} from './tsl-helpers';

export interface CoreUniforms {
  uColorHot: TslUniform<Color>;
  uColorMid: TslUniform<Color>;
  /** Soft outer falloff multiplier — controls the halo radius. */
  uHaloFalloff: TslUniform<number>;
  /** Hot center radius (0..1). Smaller = tighter hotspot. */
  uHotRadius: TslUniform<number>;
  /** Pulse amplitude. 0 = frozen (reduced-motion). */
  uPulseAmp: TslUniform<number>;
  /** Overall intensity multiplier. */
  uIntensity: TslUniform<number>;
}

export function makeCoreUniforms(hotHex: string, midHex: string): CoreUniforms {
  return {
    uColorHot: unifColor(new Color(hotHex)),
    uColorMid: unifColor(new Color(midHex)),
    uHaloFalloff: unifFloat(2.2),
    uHotRadius: unifFloat(0.08),
    uPulseAmp: unifFloat(1.0),
    uIntensity: unifFloat(1.0),
  };
}

/**
 * Build the sprite color node. Returns vec4 with premultiplied alpha so the
 * additive blend works out the same regardless of viewer expectation.
 */
export function coreColorNode(u: CoreUniforms): TslNode {
  return Fn(() => {
    // Use explicit float nodes — Mesh NodeMaterial rejects raw JS numbers on .sub().
    const centered: TslNode = uv().sub(float(0.5)).mul(float(2.0));
    const r: TslNode = length(centered);

    const pulse: TslNode = cos(time.mul(1.4)).mul(0.5).add(0.5);
    const pulseT: TslNode = mix(float(1.0), pulse, u.uPulseAmp);

    const hot = smoothstep(u.uHotRadius, float(0.0), r);
    const halo = pow(saturate(float(1.0).sub(r)), u.uHaloFalloff);

    const color = mix(vec3(u.uColorMid), vec3(u.uColorHot), hot);
    const alpha = halo.mul(pulseT).mul(u.uIntensity);

    return vec4(color.mul(alpha), alpha);
  })() as TslNode;
}
