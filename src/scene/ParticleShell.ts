/**
 * Particle shell — Fibonacci-distributed Points primitive forming the
 * sphere outline. Single BufferGeometry with three per-vertex attributes
 * (aSeed, aSize, aColorMix) and one position attribute.
 *
 * All math is GPU-resident — the only per-frame CPU work is updating the
 * `time` uniform (Three's TSL handles this automatically).
 *
 * Layer 1 (BLOOM_LAYER) so the post pipeline picks it up. Additive blending
 * with depthWrite disabled — particles overlap without z-fighting.
 */

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  Points,
} from 'three';
import { PointsNodeMaterial } from 'three/webgpu';

import { fibonacciSphere } from '../utils/fibonacci';
import type { RngFn } from '../utils/rng';
import { range } from '../utils/rng';
import {
  makeParticleUniforms,
  particleColorNode,
  particlePositionNode,
  particleSizeNode,
  type ParticleUniforms,
} from '../shaders/particle.tsl';
import { BLOOM_LAYER } from './layers';
import type { Disposable } from '../core/Lifecycle';

export interface ParticleShellOptions {
  count: number;
  radius: number;
  innerHex: string;
  outerHex: string;
  rng: RngFn;
}

export class ParticleShell implements Disposable {
  readonly points: Points;
  readonly geometry: BufferGeometry;
  readonly material: PointsNodeMaterial;
  readonly uniforms: ParticleUniforms;

  constructor(options: ParticleShellOptions) {
    const { count, radius, innerHex, outerHex, rng } = options;

    const positions = new Float32Array(count * 3);
    fibonacciSphere(count, radius, positions);

    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const colorMix = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      seeds[i] = rng();
      sizes[i] = range(rng, 0.5, 1.5);
      colorMix[i] = rng();
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1));
    geometry.setAttribute('aSize', new Float32BufferAttribute(sizes, 1));
    geometry.setAttribute('aColorMix', new Float32BufferAttribute(colorMix, 1));
    geometry.computeBoundingSphere();

    const uniforms = makeParticleUniforms(innerHex, outerHex);

    const material = new PointsNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    material.positionNode = particlePositionNode(uniforms);
    material.colorNode = particleColorNode(uniforms);
    material.sizeNode = particleSizeNode(2.0);

    const points = new Points(geometry, material);
    points.frustumCulled = false;
    points.layers.set(BLOOM_LAYER);
    points.name = 'ParticleShell';

    this.points = points;
    this.geometry = geometry;
    this.material = material;
    this.uniforms = uniforms;
  }

  /** Apply a palette change at runtime. */
  setPalette(innerHex: string, outerHex: string): void {
    this.uniforms.uColorInner.value.set(innerHex);
    this.uniforms.uColorOuter.value.set(outerHex);
  }

  /** Used by reduced-motion mode to freeze breathing. */
  setBreatheAmplitude(amp: number): void {
    this.uniforms.uBreatheAmp.value = amp;
  }

  /** Used by ambient mode and fade-in/out to soften brightness. */
  setIntensity(intensity: number): void {
    this.uniforms.uIntensity.value = intensity;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
