/**
 * Particle shell — TSL shader graph (debug-minimal version).
 *
 * Bisecting the original graph to find what TSL doesn't like. Iterations
 * land back to the full graph once the offending pattern is identified.
 */

import {
  Fn,
  positionLocal,
} from 'three/tsl';
import { Color } from 'three';

import {
  attr,
  float,
  mix,
  smoothstep,
  unifColor,
  unifFloat,
  vec3,
  vec4,
  type TslNode,
  type TslUniform,
} from './tsl-helpers';

export interface ParticleUniforms {
  uColorInner: TslUniform<Color>;
  uColorOuter: TslUniform<Color>;
  uIntensity: TslUniform<number>;
  uBreatheAmp: TslUniform<number>;
}

export function makeParticleUniforms(
  innerHex: string,
  outerHex: string,
): ParticleUniforms {
  return {
    uColorInner: unifColor(new Color(innerHex)),
    uColorOuter: unifColor(new Color(outerHex)),
    uIntensity: unifFloat(1.0),
    uBreatheAmp: unifFloat(1.0),
  };
}

export function particlePositionNode(u: ParticleUniforms): TslNode {
  void u;
  return Fn(() => {
    return positionLocal;
  })() as TslNode;
}

export function particleColorNode(u: ParticleUniforms): TslNode {
  return Fn(() => {
    const aColorMix = attr('aColorMix', 'float');
    const aSize = attr('aSize', 'float');
    const baseColor = mix(vec3(u.uColorInner), vec3(u.uColorOuter), aColorMix);
    // pointUV relies on gl_PointCoord and is WebGL-only. WebGPU points are
    // rendered as 1px primitives, so we keep a backend-safe alpha/intensity
    // modulation from aSize instead of a circular sprite mask.
    const alpha = smoothstep(0.6, 1.4, aSize);
    return vec4(baseColor.mul(alpha), alpha);
  })() as TslNode;
}

export function particleSizeNode(baseSize: number = 2.0): TslNode {
  return Fn(() => {
    return float(baseSize);
  })() as TslNode;
}
