/**
 * Central core — stacked billboards forming the bright hotspot at the orb center.
 *
 * Originally implemented with SpriteNodeMaterial; several WebGPU backends failed
 * to draw those sprites while Points/Mesh arcs rendered fine. We now use standard
 * PlaneGeometry meshes + NodeMaterial + per-frame billboard alignment against the
 * active camera so `coreHot` / `coreMid` always show up.
 */

import {
  AdditiveBlending,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';
import { NodeMaterial } from 'three/webgpu';

import { coreColorNode, makeCoreUniforms, type CoreUniforms } from '../shaders/core.tsl';
import { BLOOM_LAYER } from './layers';
import type { Disposable } from '../core/Lifecycle';

const _qa = new Quaternion();

export interface CoreOptions {
  hotHex: string;
  midHex: string;
  /** Sphere radius — scales billboard sizes relative to shell radius. */
  sphereRadius: number;
  /** Local-space offset of the core inside the sphere. */
  offset?: Vector3;
}

interface CoreLayer {
  mesh: Mesh;
  material: NodeMaterial;
  uniforms: CoreUniforms;
}

export class Core implements Disposable {
  readonly group: Group;
  private readonly layers: CoreLayer[] = [];
  /** Shared unit quad — three stacked meshes reference one geometry. */
  private readonly geometry: PlaneGeometry;

  constructor(options: CoreOptions) {
    const { hotHex, midHex, sphereRadius, offset } = options;
    const off = offset ?? new Vector3(0, 0, 0);

    this.group = new Group();
    this.group.name = 'Core';
    this.group.position.copy(off).multiplyScalar(sphereRadius);

    this.geometry = new PlaneGeometry(1, 1);

    const layerSpecs: Array<{
      scale: number;
      hotRadius: number;
      haloFalloff: number;
      intensity: number;
      pulseAmp: number;
    }> = [
      { scale: 0.22, hotRadius: 0.04, haloFalloff: 1.2, intensity: 1.4, pulseAmp: 1.0 },
      { scale: 0.52, hotRadius: 0.18, haloFalloff: 2.5, intensity: 0.7, pulseAmp: 0.6 },
      { scale: 1.15, hotRadius: 0.5, haloFalloff: 3.5, intensity: 0.35, pulseAmp: 0.3 },
    ];

    for (const spec of layerSpecs) {
      const uniforms = makeCoreUniforms(hotHex, midHex);
      uniforms.uHotRadius.value = spec.hotRadius;
      uniforms.uHaloFalloff.value = spec.haloFalloff;
      uniforms.uIntensity.value = spec.intensity;
      uniforms.uPulseAmp.value = spec.pulseAmp;

      const material = new NodeMaterial();
      material.transparent = true;
      material.depthWrite = false;
      material.depthTest = false;
      material.blending = AdditiveBlending;
      material.side = DoubleSide;
      material.colorNode = coreColorNode(uniforms);

      const mesh = new Mesh(this.geometry, material);
      mesh.scale.setScalar(spec.scale * sphereRadius);
      mesh.layers.set(BLOOM_LAYER);
      mesh.frustumCulled = false;
      mesh.renderOrder = 50 + this.layers.length;
      this.group.add(mesh);

      this.layers.push({ mesh, material, uniforms });
    }
  }

  /**
   * Face the camera while staying parented under the rotating sphere root.
   * `parentWorldQuaternion` should be `root.getWorldQuaternion(...)`.
   */
  alignBillboard(parentWorldQuaternion: Quaternion, cameraWorldQuaternion: Quaternion): void {
    _qa.copy(parentWorldQuaternion).invert().multiply(cameraWorldQuaternion);
    this.group.quaternion.copy(_qa);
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
    this.geometry.dispose();
    for (const l of this.layers) {
      l.material.dispose();
    }
    this.layers.length = 0;
  }
}
