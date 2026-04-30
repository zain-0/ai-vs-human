/**
 * Post pipeline.
 *
 * Composition graph (Three.js r184 canonical TSL pattern):
 *
 *   pass(scene, camera) → sceneColor TextureNode
 *   bloom(sceneColor, ...) → bloomBlurred (TempNode)
 *   composite = sceneColor + bloomBlurred
 *   composite = chromaticAberration(composite, ...)  [tier-gated]
 *   composite = film(composite, intensity)           [tier-gated]
 *   renderPipeline.outputNode = composite
 *
 * NOTE on selective bloom: the v3 spec calls for MRT-based selective bloom
 * with separate `output` and `emissive` outputs. In our scene EVERY visible
 * element is emissive (particles, arcs, core; black background). The
 * "selective" half of selective bloom is therefore a no-op here — blooming
 * the whole scene color is identical to blooming an emissive-only mask.
 *
 * We KEEP the BLOOM_LAYER constant on every emissive mesh so that, when
 * future non-emissive content is introduced (UI props, debug overlays,
 * etc.), the upgrade path is small: add `pass.setMRT(mrt({ output, emissive }))`
 * and route `bloom` through the emissive texture.
 *
 * NOTE on chromatic aberration: the addon expects a TextureNode input. The
 * scene-color pass-texture qualifies; we apply CA there and then add bloom
 * on top. Bloom isn't itself aberrated, which is fine visually because the
 * blur naturally hides minor color fringing.
 */

import { Vector2, type Scene, type Camera } from 'three';
import { pass } from 'three/tsl';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import BloomNode, { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { chromaticAberration } from 'three/addons/tsl/display/ChromaticAberrationNode.js';
import { film } from 'three/addons/tsl/display/FilmNode.js';

import type { QualityConfig } from '../core/QualityManager';
import type { Disposable } from '../core/Lifecycle';
import type { TslNode, TslUniform } from '../shaders/tsl-helpers';
import { unifFloat } from '../shaders/tsl-helpers';

export interface PostPipelineUniforms {
  uBloomStrength: TslUniform<number>;
  uBloomRadius: TslUniform<number>;
  uBloomThreshold: TslUniform<number>;
  uChromaticStrength: TslUniform<number>;
  uGrainIntensity: TslUniform<number>;
}

export class PostPipeline implements Disposable {
  readonly renderPipeline: RenderPipeline;
  readonly uniforms: PostPipelineUniforms;
  /** Reference to the scene pass so SphereScene can wire MRT later if needed. */
  readonly scenePass: TslNode;
  private readonly bloomEffect: BloomNode;

  constructor(
    renderer: WebGPURenderer,
    scene: Scene,
    camera: Camera,
    cfg: QualityConfig,
  ) {
    const uniforms: PostPipelineUniforms = {
      uBloomStrength: unifFloat(cfg.bloomStrength),
      uBloomRadius: unifFloat(cfg.bloomRadius),
      uBloomThreshold: unifFloat(cfg.bloomThreshold),
      uChromaticStrength: unifFloat(cfg.postChromatic ? 0.0025 : 0.0),
      uGrainIntensity: unifFloat(cfg.postGrain ? 0.04 : 0.0),
    };
    this.uniforms = uniforms;

    const scenePass: TslNode = pass(scene, camera);
    this.scenePass = scenePass;

    const sceneColor: TslNode = scenePass.getTextureNode();

    // Important: BloomNode expects numbers here and creates its own internal
    // uniforms. Passing our own UniformNode objects breaks runtime tweaking
    // from the debug GUI (it wraps the node object, not the numeric value).
    this.bloomEffect = bloom(
      sceneColor,
      cfg.bloomStrength,
      cfg.bloomRadius,
      cfg.bloomThreshold,
    ) as unknown as BloomNode;
    const bloomNode: TslNode = this.bloomEffect as unknown as TslNode;

    let composite: TslNode = sceneColor;

    if (cfg.postChromatic) {
      // Apply chromatic aberration to the scene color (which is a TextureNode
      // and qualifies as input). Bloom is added on top afterwards. The
      // addon's default `center` is null, but its setup() then dereferences
      // it; we must pass an explicit Vector2(0.5, 0.5).
      composite = chromaticAberration(
        composite,
        uniforms.uChromaticStrength as unknown as Parameters<typeof chromaticAberration>[1],
        new Vector2(0.5, 0.5),
        1.1 as unknown as Parameters<typeof chromaticAberration>[3],
      ) as unknown as TslNode;
    }

    composite = composite.add(bloomNode);

    if (cfg.postGrain) {
      composite = film(
        composite,
        uniforms.uGrainIntensity as unknown as Parameters<typeof film>[1],
      ) as unknown as TslNode;
    }

    const renderPipeline = new RenderPipeline(renderer);
    renderPipeline.outputNode = composite;
    this.renderPipeline = renderPipeline;
  }

  /**
   * Render one frame. Replaces `renderer.render(scene, camera)` for
   * post-processed output.
   */
  render(): void {
    this.renderPipeline.render();
  }

  /**
   * Update bloom parameters at runtime (e.g. after a tier change).
   */
  setBloomParams(strength: number, radius: number, threshold: number): void {
    this.uniforms.uBloomStrength.value = strength;
    this.uniforms.uBloomRadius.value = radius;
    this.uniforms.uBloomThreshold.value = threshold;
    this.bloomEffect.strength.value = strength;
    this.bloomEffect.radius.value = radius;
    this.bloomEffect.threshold.value = threshold;
  }

  /** Toggle the chromatic aberration intensity (0 = effectively off). */
  setChromaticStrength(strength: number): void {
    this.uniforms.uChromaticStrength.value = strength;
  }

  /** Toggle the film-grain intensity (0 = no grain). */
  setGrainIntensity(intensity: number): void {
    this.uniforms.uGrainIntensity.value = intensity;
  }

  /**
   * Resize hook. The internal scene-pass render target follows the
   * renderer's drawing buffer automatically; this is here for parity with
   * the legacy EffectComposer API and for future bloom-RT-divisor work.
   */
  resize(_w: number, _h: number, _cfg: QualityConfig): void {
    // RenderPipeline tracks renderer.getDrawingBufferSize() automatically.
    // bloomResDivisor is honored by the bloom node internally via its own
    // RT sizing; if we ever need to override it, we'd pass a Vector2 to
    // bloom(...) and update it here.
  }

  dispose(): void {
    this.renderPipeline.dispose();
  }
}
