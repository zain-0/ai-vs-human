/**
 * Parametric tube geometry generator.
 *
 * Produces a flat strip of (numSegments+1) * radialSegments vertices.
 * Each vertex carries:
 *   - aRingIdx (float, integer-valued) — which ring along the curve
 *   - aAngleIdx (float, integer-valued) — which corner around the ring
 *   - aT (float) — aRingIdx / numSegments, kept separately for fragment-stage
 *     lifecycle taper (cheaper than recomputing in the FS)
 * The `position` attribute is just zeros (3 floats per vertex). The vertex
 * shader computes the real position from the uniform curve arrays and the
 * two ring/angle attributes. We still need a `position` attribute on the
 * BufferGeometry because three.js expects one for materials that build on
 * BufferGeometry plumbing — its actual values are ignored by our shader.
 *
 * Triangulation: between rings i and i+1 we form `radialSegments` quads,
 * each split into 2 tris. Indexes wrap modulo radialSegments to close
 * the angular loop without a duplicated seam vertex.
 *
 * Counts (for sanity):
 *   radialSegments=6, numSegments=22 → 138 verts, 264 tris, 792 indices
 *   * 8 arcs * 3 layers = 24 meshes; 3312 verts, 6336 tris total.
 */

import { BufferGeometry, BufferAttribute, Float32BufferAttribute, Uint16BufferAttribute, Uint32BufferAttribute } from 'three';

export interface ArcTubeGeometryParams {
  /** Number of segments along the curve (matches curveSegments+1 ring count). */
  numSegments: number;
  /** Number of corners around each ring. 6 is a good default for visual + perf. */
  radialSegments: number;
}

export function createArcTubeGeometry(params: ArcTubeGeometryParams): BufferGeometry {
  const { numSegments, radialSegments } = params;
  const ringCount = numSegments + 1;
  const vertCount = ringCount * radialSegments;

  const positions = new Float32Array(vertCount * 3);
  const ringIdx = new Float32Array(vertCount);
  const angleIdx = new Float32Array(vertCount);
  const tValues = new Float32Array(vertCount);

  let v = 0;
  for (let r = 0; r < ringCount; r++) {
    const t = r / numSegments;
    for (let a = 0; a < radialSegments; a++) {
      ringIdx[v] = r;
      angleIdx[v] = a;
      tValues[v] = t;
      v++;
    }
  }

  const triCount = numSegments * radialSegments * 2;
  const idxCount = triCount * 3;
  const useUint32 = vertCount > 65535;
  const indices = useUint32 ? new Uint32Array(idxCount) : new Uint16Array(idxCount);

  let i = 0;
  for (let r = 0; r < numSegments; r++) {
    const baseA = r * radialSegments;
    const baseB = (r + 1) * radialSegments;
    for (let a = 0; a < radialSegments; a++) {
      const aNext = (a + 1) % radialSegments;
      const a0 = baseA + a;
      const a1 = baseA + aNext;
      const b0 = baseB + a;
      const b1 = baseB + aNext;
      // tri 1: a0, b0, b1
      indices[i++] = a0;
      indices[i++] = b0;
      indices[i++] = b1;
      // tri 2: a0, b1, a1
      indices[i++] = a0;
      indices[i++] = b1;
      indices[i++] = a1;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aRingIdx', new Float32BufferAttribute(ringIdx, 1));
  geometry.setAttribute('aAngleIdx', new Float32BufferAttribute(angleIdx, 1));
  geometry.setAttribute('aT', new Float32BufferAttribute(tValues, 1));
  geometry.setIndex(
    useUint32
      ? new Uint32BufferAttribute(indices, 1)
      : new Uint16BufferAttribute(indices, 1),
  );

  // We don't compute a bounding box/sphere because the shader drives real
  // positions from uniforms, not from the position attribute. We MUST set
  // frustumCulled = false on every mesh built from this geometry.
  return geometry;
}
