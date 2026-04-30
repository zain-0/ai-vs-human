/**
 * Dev-only debug GUI.
 *
 * Imported dynamically from src/index.ts only when `?debug=1` is present
 * in the URL, so it is fully tree-shaken from production bundles.
 *
 * Provides live controls for:
 *   - Tier (low / medium / high)
 *   - Palette colors (6 swatches)
 *   - Bloom strength / radius / threshold
 *   - Chromatic aberration strength
 *   - Film grain intensity
 *   - Renderer.info readout (draw calls, triangles, geometries, programs)
 *   - FPS approximation (rolling 60-frame window)
 *   - Backend (WebGPU vs WebGL2)
 *
 * Uses lil-gui for a small footprint (~10 KB gzipped), but is excluded
 * from production via dynamic import.
 */

import GUI from 'lil-gui';
import type { EnergySphere, Palette } from '../core/EnergySphere';
import type { Tier } from '../core/QualityManager';

interface DebugInfoSnapshot {
  fps: number;
  drawCalls: number;
  triangles: number;
  points: number;
  geometries: number;
  textures: number;
  tier: Tier | 'unknown';
  backend: 'webgpu' | 'webgl2' | 'unknown';
}

export interface DebugGuiHandle {
  dispose(): void;
}

export function attachDebugGui(sphere: EnergySphere): DebugGuiHandle {
  const cfg = sphere.getConfig();
  if (!cfg) {
    console.warn('[debugGui] EnergySphere not started yet; controls disabled.');
    return { dispose: () => undefined };
  }

  const gui = new GUI({ title: 'Energy Sphere — Dev', width: 300 });
  // Reposition default top-right with a touch of inset and translucency.
  gui.domElement.style.position = 'fixed';
  gui.domElement.style.top = '12px';
  gui.domElement.style.right = '12px';
  gui.domElement.style.zIndex = '9999';
  gui.domElement.style.opacity = '0.92';

  // ----- Tier -----
  const tierState = { tier: cfg.tier as Tier };
  gui
    .add(tierState, 'tier', ['low', 'medium', 'high'])
    .name('quality tier')
    .onFinishChange((v: Tier) => sphere.setTier(v));

  // ----- Palette -----
  const palette: Palette = {
    particleInner: '#00d4ff',
    particleOuter: '#6a3fff',
    coreHot: '#ffffff',
    coreMid: '#ff5ce0',
    arcCore: '#ffffff',
    arcGlow: '#5a3fff',
  };
  const paletteFolder = gui.addFolder('palette');
  for (const key of Object.keys(palette) as Array<keyof Palette>) {
    paletteFolder
      .addColor(palette, key)
      .name(key)
      .onChange((v: string) => sphere.setPalette({ [key]: v } as Partial<Palette>));
  }
  paletteFolder.close();

  // ----- Bloom / post -----
  const post = {
    bloomStrength: cfg.bloomStrength,
    bloomRadius: cfg.bloomRadius,
    bloomThreshold: cfg.bloomThreshold,
    chromatic: cfg.postChromatic ? 0.0025 : 0.0,
    grain: cfg.postGrain ? 0.04 : 0.0,
  };
  const postFolder = gui.addFolder('post');
  postFolder
    .add(post, 'bloomStrength', 0, 3, 0.01)
    .onChange((v: number) => sphere.setBloomStrength(v));
  postFolder
    .add(post, 'bloomRadius', 0, 1.5, 0.01)
    .onChange((v: number) => sphere.setBloomRadius(v));
  postFolder
    .add(post, 'bloomThreshold', 0, 1, 0.01)
    .onChange((v: number) => sphere.setBloomThreshold(v));
  postFolder
    .add(post, 'chromatic', 0, 0.02, 0.0001)
    .name('chromatic aberration')
    .onChange((v: number) => sphere.setChromaticStrength(v));
  postFolder
    .add(post, 'grain', 0, 0.2, 0.001)
    .name('film grain')
    .onChange((v: number) => sphere.setGrainIntensity(v));

  // ----- Rotation -----
  const rotation = { x: 0.0, y: 0.05 };
  const rotFolder = gui.addFolder('rotation (rad/s)');
  rotFolder
    .add(rotation, 'x', -1, 1, 0.001)
    .onChange((v: number) => sphere.setRotation({ x: v }));
  rotFolder
    .add(rotation, 'y', -1, 1, 0.001)
    .onChange((v: number) => sphere.setRotation({ y: v }));
  rotFolder.close();

  // ----- Pointer -----
  const pointer = { reactive: true };
  gui
    .add(pointer, 'reactive')
    .name('react to pointer')
    .onChange((v: boolean) => sphere.setReactToPointer(v));

  // ----- Live readout -----
  const info: DebugInfoSnapshot = {
    fps: 0,
    drawCalls: 0,
    triangles: 0,
    points: 0,
    geometries: 0,
    textures: 0,
    tier: cfg.tier,
    backend: sphere.getBackend() ?? 'unknown',
  };
  const infoFolder = gui.addFolder('info');
  infoFolder.add(info, 'fps').listen().disable();
  infoFolder.add(info, 'drawCalls').listen().disable();
  infoFolder.add(info, 'triangles').listen().disable();
  infoFolder.add(info, 'points').listen().disable();
  infoFolder.add(info, 'geometries').listen().disable();
  infoFolder.add(info, 'textures').listen().disable();
  infoFolder.add(info, 'backend').listen().disable();

  // Rolling FPS window (sample every animation frame, average over 60).
  const samples: number[] = [];
  let lastT = performance.now();
  let rafId = 0;
  const tick = (): void => {
    const now = performance.now();
    const dt = now - lastT;
    lastT = now;
    if (dt > 0 && dt < 1000) {
      samples.push(1000 / dt);
      if (samples.length > 60) samples.shift();
    }
    if (samples.length > 0) {
      const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
      info.fps = Math.round(avg * 10) / 10;
    }
    const snap = sphere.getRendererInfo();
    if (snap) {
      info.drawCalls = snap.drawCalls;
      info.triangles = snap.triangles;
      info.points = snap.points;
      info.geometries = snap.geometries;
      info.textures = snap.textures;
    }
    info.tier = (sphere.getConfig()?.tier ?? 'unknown') as Tier;
    info.backend = sphere.getBackend() ?? 'unknown';
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);

  return {
    dispose() {
      cancelAnimationFrame(rafId);
      gui.destroy();
    },
  };
}
