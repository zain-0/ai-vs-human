/**
 * Central core — stacked sprites that form the bright off-center hotspot.
 *
 * Three layers, additive, all on the bloom layer. The reference image shows
 * the core slightly above + left of the sphere center, so we mount the
 * group at a small offset.
 *
 *   Layer 0 (smallest): tight hot-white hotspot
 *   Layer 1 (mid): pink/violet halo, ~3x the radius
 *   Layer 2 (outer): soft violet bloom, ~7x the radius
 *
 * Each sprite shares the same TSL graph but with different scale + uniform
 * tuning so we get a proper light-falloff stack without having to
 * implement a volumetric solution.
 */

import {
  AdditiveBlending,
  Group,
  Sprite,
  Vector3,
} from 'three';
import { SpriteNodeMaterial } from 'three/webgpu';

import { coreColorNode, makeCoreUniforms, type CoreUniforms } from '../shaders/core.tsl';
import { BLOOM_LAYER } from './layers';
import type { Disposable } from '../core/Lifecycle';

export interface CoreOptions {
  hotHex: string;
  midHex: string;
  /** Sphere radius — the core is positioned/scaled relative to this. */
  sphereRadius: number;
  /** Local-space offset of the core inside the sphere (small). */
  offset?: Vector3;
}

interface CoreLayer {
  sprite: Sprite;
  material: SpriteNodeMaterial;
  uniforms: CoreUniforms;
}

export class Core implements Disposable {
  readonly group: Group;
  private readonly layers: CoreLayer[] = [];

  constructor(options: CoreOptions) {
    const { hotHex, midHex, sphereRadius, offset } = options;
    const off = offset ?? new Vector3(-0.08, 0.18, 0.0);

    this.group = new Group();
    this.group.name = 'Core';
    this.group.position.copy(off).multiplyScalar(sphereRadius);

    const layerSpecs: Array<{
      scale: number;
      hotRadius: number;
      haloFalloff: number;
      intensity: number;
      pulseAmp: number;
    }> = [
      { scale: 0.18, hotRadius: 0.04, haloFalloff: 1.2, intensity: 1.4, pulseAmp: 1.0 },
      { scale: 0.45, hotRadius: 0.18, haloFalloff: 2.5, intensity: 0.7, pulseAmp: 0.6 },
      { scale: 1.05, hotRadius: 0.5, haloFalloff: 3.5, intensity: 0.35, pulseAmp: 0.3 },
    ];

    for (const spec of layerSpecs) {
      const uniforms = makeCoreUniforms(hotHex, midHex);
      uniforms.uHotRadius.value = spec.hotRadius;
      uniforms.uHaloFalloff.value = spec.haloFalloff;
      uniforms.uIntensity.value = spec.intensity;
      uniforms.uPulseAmp.value = spec.pulseAmp;

      const material = new SpriteNodeMaterial({
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      });
      material.colorNode = coreColorNode(uniforms);

      const sprite = new Sprite(material);
      sprite.scale.setScalar(spec.scale * sphereRadius);
      sprite.layers.set(BLOOM_LAYER);
      this.group.add(sprite);

      this.layers.push({ sprite, material, uniforms });
    }
  }

  setPalette(hotHex: string, midHex: string): void {
    for (const l of this.layers) {
      l.uniforms.uColorHot.value.set(hotHex);
      l.uniforms.uColorMid.value.set(midHex);
    }
  }

  setPulseAmplitude(amp: number): void {
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      if (!layer) continue;
      const base = [1.0, 0.6, 0.3][i] ?? 0;
      layer.uniforms.uPulseAmp.value = base * amp;
    }
  }

  setIntensity(intensity: number): void {
    const base = [1.4, 0.7, 0.35];
    for (let i = 0; i < this.layers.length; i++) {
      const layer = this.layers[i];
      if (!layer) continue;
      layer.uniforms.uIntensity.value = (base[i] ?? 1) * intensity;
    }
  }

  dispose(): void {
    for (const l of this.layers) {
      l.material.dispose();
    }
    this.layers.length = 0;
  }
}
