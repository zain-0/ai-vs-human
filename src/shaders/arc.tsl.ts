/**
 * Arc tube — TSL shader graph.
 *
 * The geometry is a flat 1D strip of vertices:
 *   - aRingIdx (uint, 0..N): which ring along the curve this vertex belongs to.
 *   - aAngleIdx (uint, 0..radialSegments-1): which corner around the ring.
 *   - aT (float, 0..1): aRingIdx / N, kept separately for fragment-stage use
 *     (lifecycle taper, fade in/out shape).
 *
 * Per-frame uniform arrays (length N+1, mutated in place by Arc.regenerate):
 *   - uCurvePoints[i] : sampled position
 *   - uTangents[i]    : unit tangent
 *   - uNormals[i]     : parallel-transported unit normal
 *
 * Vertex stage:
 *   1. Read ring i via aRingIdx; sample P, T, N from uniform arrays.
 *   2. Compute B = cross(T, N).
 *   3. angle = aAngleIdx / radialSegments * TAU
 *   4. pos = P + uRadius * (N*cos(angle) + B*sin(angle))
 *   5. Project to clip space.
 *
 * Fragment stage:
 *   - alpha = uOpacity * fadeIn(uLifeT) * fadeOut(uLifeT) * taper(aT)
 *   - color = uColor (additive blending in material)
 *
 * The CPU side is responsible for:
 *   - Generating the geometry once at construction (Arc.ts).
 *   - Mutating uCurvePoints / uTangents / uNormals in place on regenerate.
 *   - Setting uLifeT each frame.
 *
 * frustumCulled MUST be set to false on the mesh — the bounding box of a 1D
 * position attribute is meaningless; without this flag the mesh disappears.
 */

import { Fn, uniformArray } from 'three/tsl';
import { Vector3, Color } from 'three';

import {
  attr,
  cos,
  cross,
  float,
  mix,
  pow,
  sin,
  smoothstep,
  unifColor,
  unifFloat,
  vec4,
  type TslNode,
  type TslUniform,
} from './tsl-helpers';

export interface ArcUniforms {
  uColor: TslUniform<Color>;
  uOpacity: TslUniform<number>;
  uRadius: TslUniform<number>;
  /** Lifecycle progress in [0, 1]. 0 = born, 1 = recycle. */
  uLifeT: TslUniform<number>;
  /** Curve sample positions (length N+1). Mutated in place each regenerate. */
  curvePoints: Vector3[];
  /** Unit tangent at each sample point. Mutated in place each regenerate. */
  tangents: Vector3[];
  /** Parallel-transported unit normal. Mutated in place each regenerate. */
  normals: Vector3[];
  /** TSL node accessors built once at material construction. */
  uCurvePointsNode: TslNode;
  uTangentsNode: TslNode;
  uNormalsNode: TslNode;
}

export function makeArcUniforms(
  numSegments: number,
  colorHex: string,
  opacity: number,
  radius: number,
): ArcUniforms {
  const ringCount = numSegments + 1;
  const curvePoints: Vector3[] = [];
  const tangents: Vector3[] = [];
  const normals: Vector3[] = [];
  for (let i = 0; i < ringCount; i++) {
    curvePoints.push(new Vector3());
    tangents.push(new Vector3(1, 0, 0));
    normals.push(new Vector3(0, 1, 0));
  }
  return {
    uColor: unifColor(new Color(colorHex)),
    uOpacity: unifFloat(opacity),
    uRadius: unifFloat(radius),
    uLifeT: unifFloat(0.0),
    curvePoints,
    tangents,
    normals,
    uCurvePointsNode: uniformArray(curvePoints, 'vec3') as unknown as TslNode,
    uTangentsNode: uniformArray(tangents, 'vec3') as unknown as TslNode,
    uNormalsNode: uniformArray(normals, 'vec3') as unknown as TslNode,
  };
}

/**
 * Vertex stage — returns a clip-space vec4. We use `modelViewProjection`
 * from TSL to project the computed world-ish position. The arc is local
 * to the SphereScene root, so the model matrix is identity (or rotation
 * applied at the root group) — same as if we'd written `positionLocal`.
 */
export function arcPositionNode(
  u: ArcUniforms,
  radialSegments: number,
): TslNode {
  return Fn(() => {
    const aRingIdx = attr('aRingIdx', 'float');
    const aAngleIdx = attr('aAngleIdx', 'float');

    const P: TslNode = u.uCurvePointsNode.element(aRingIdx);
    const T: TslNode = u.uTangentsNode.element(aRingIdx);
    const N: TslNode = u.uNormalsNode.element(aRingIdx);
    const B: TslNode = cross(T, N);

    const TAU = Math.PI * 2;
    const angle = aAngleIdx.div(float(radialSegments)).mul(TAU);
    const cosA = cos(angle);
    const sinA = sin(angle);

    const offset = N.mul(cosA).add(B.mul(sinA)).mul(u.uRadius);
    const pos = P.add(offset);

    // Returning a local-space vec3; the NodeMaterial pipeline applies the
    // model-view-projection transform automatically.
    return pos;
  })() as TslNode;
}

/**
 * Fragment stage — returns vec4 (RGBA, additive). Lifecycle envelope:
 * fade in over the first 12% of life, hold, fade out over the last 25%.
 * Endpoint taper softens the head/tail of the arc so it doesn't look like
 * a hard-edged sausage.
 */
export function arcColorNode(u: ArcUniforms): TslNode {
  return Fn(() => {
    const aT = attr('aT', 'float');
    const fadeIn = smoothstep(float(0.0), float(0.12), u.uLifeT);
    const fadeOut = float(1.0).sub(smoothstep(float(0.75), float(1.0), u.uLifeT));
    const taperHead = smoothstep(float(0.0), float(0.08), aT);
    const taperTail = float(1.0).sub(smoothstep(float(0.92), float(1.0), aT));
    const lifecycle = fadeIn.mul(fadeOut);
    const taper = taperHead.mul(taperTail);
    // mild brightness pulse along the curve so arcs feel like current
    const flicker = pow(mix(float(0.7), float(1.0), aT), 1.6);
    const alpha = u.uOpacity.mul(lifecycle).mul(taper).mul(flicker);
    return vec4(u.uColor.mul(alpha), alpha);
  })() as TslNode;
}
