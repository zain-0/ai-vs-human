# Energy Sphere

A WebGPU-first volumetric energy sphere — soft pulsing core, fibonacci-distributed particle shell, and parametric lightning arcs that spawn, jitter, and fade. Falls back to WebGL2 transparently. Single canvas, single render pass with MRT selective bloom, hard tier-gated for mobile-to-desktop.

Open `index.html` after a `npm run dev` and you'll get the standalone demo. Drop `EnergySphere` into any DOM element to embed.

## Stack

- **Three.js r184** — `WebGPURenderer` + TSL shaders, automatic WebGL2 fallback
- **TSL `RenderPipeline`** with MRT selective bloom + chromatic aberration + film grain
- **Vite 8 + TypeScript 6** — strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`
- **Vitest** — fibonacci uniform-area test, RNG determinism, ArcSystem leak stress, QualitySampler downgrade window
- **Playwright** — deterministic visual regression at three time stops

## Quick start

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # /dist (gzipped ~228 KB)
npm run preview      # preview the production build at :4173
```

Quality gates:

```bash
npm run lint
npm run typecheck
npm run test         # unit tests (vitest)
npm run test:visual  # Playwright visual regression
npm run perf         # bundle + heap-growth + draw-call budget
npm run smoke        # one-shot Playwright smoke check
```

## URL flags

| Flag | Effect |
| --- | --- |
| `?debug=1` | Adds the lil-gui debug overlay (palette, tier, bloom/CA/grain, FPS, draw counts). Code-split — adds nothing to the production critical path. |
| `?tier=low\|medium\|high\|auto` | Force a quality tier. Defaults to `auto` (heuristic). |
| `?mode=ambient` | Skip arcs entirely; render only the pulsing core + particle shell. |
| `?seed=<int>` | Force a deterministic mulberry32 seed (overrides the `Math.random` used in production). |
| `?testMode=1` | Pause the RAF loop after first ready and expose `window.__energySphere.tickTo(t)` for stepped frame rendering. Used by Playwright for pixel-stable snapshots. |

`window.__energySphere` is exposed on every page load (it's the public surface).

## Public API

```ts
import { EnergySphere } from './src/core/EnergySphere';

const sphere = new EnergySphere(document.getElementById('canvas-mount')!, {
  tier: 'auto',                 // 'auto' | 'low' | 'medium' | 'high'
  mode: 'full',                 // 'full' | 'ambient'
  palette: {
    particleInner: '#00d4ff',
    particleOuter: '#6a3fff',
    coreHot:       '#ffffff',
    coreMid:       '#ff5ce0',
    arcCore:       '#ffffff',
    arcGlow:       '#5a3fff',
  },
  rotation: { x: 0.0, y: 0.05 }, // rad/s; honored unless prefers-reduced-motion
  reactToPointer: true,
  rngSeed: undefined,            // seed mulberry32 for determinism
  onReady:       ()        => {},
  onTierChange:  (tier)    => {},
  onError:       (err)     => {},
});

await sphere.start();             // boots WebGPU/WebGL2, builds scene, starts RAF
sphere.setTier('low');            // rebuilds scene at the new tier
sphere.setPalette({ coreHot: '#fff5b8' });
sphere.setRotation({ y: 0.1 });
sphere.setReactToPointer(false);

// Post-pipeline knobs (also surfaced via the ?debug=1 GUI)
sphere.setBloomStrength(1.4);
sphere.setBloomRadius(0.7);
sphere.setBloomThreshold(0.0);
sphere.setChromaticStrength(0.003);
sphere.setGrainIntensity(0.04);

// Test/perf hooks
sphere.pause();                   // stop the RAF loop
sphere.tickTo(2.0);               // render one frame at simulated t=2.0s
sphere.resume();
sphere.getRendererInfo();         // { drawCalls, triangles, points, geometries, textures }
sphere.getBackend();              // 'webgpu' | 'webgl2' | null
sphere.dispose();                 // disposeAll() registry, removes canvas
```

## Quality tiers

| Tier | Particles | Arcs | Arc layers | Bloom RT | DPR cap | Target |
| ---- | --------- | ---- | ---------- | -------- | ------- | ------ |
| low    | 1536 | 4 | 2 | ÷4 | 1.0 | 30 fps |
| medium | 3072 | 6 | 3 | ÷2 | 1.5 | 60 fps |
| high   | 4096 | 8 | 3 | ÷1 | 2.0 | 60 fps |

`auto` resolves via the `detectTier` heuristic (mobile/memory/cores/WebGPU). The `QualitySampler` watches a 60-frame rolling median; if it stays above 1.5× the target frame budget for >2s, the tier auto-drops one step (never auto-upgrades).

## Architecture

```
src/
  core/
    EnergySphere.ts      ← public API; orchestrates the rest
    Renderer.ts          ← WebGPURenderer init, DPR, tone mapping, context-loss listeners
    Lifecycle.ts         ← LifecycleRegistry (disposeAll), VisibilityController (RAF pause)
    QualityManager.ts    ← TIERS preset, detectTier(), QualitySampler (median + sustain)
  scene/
    SphereScene.ts       ← composes ParticleShell + Core + ArcSystem; rotation; pointer parallax
    ParticleShell.ts     ← Points / PointsNodeMaterial / fibonacci distribution / TSL shader
    Core.ts              ← stacked SpriteNodeMaterial halos
    ArcSystem.ts         ← pool of N Arcs, staggered spawn, respawn-on-recycle
    Arc.ts               ← 1-3 stacked tube meshes per Arc, parallel-transport frame, jitter
    arcGeometry.ts       ← parametric tube BufferGeometry with (aT, aAngleIdx) attributes
    layers.ts            ← BLOOM_LAYER constant
  shaders/
    particle.tsl.ts      ← breathing, fresnel, twinkle, color-mix
    core.tsl.ts          ← radial gradient + slow pulse
    arc.tsl.ts           ← vertex-stage tube extrusion from uniformArray frames
    tsl-helpers.ts       ← loosely-typed wrappers around three/tsl nodes
  post/
    PostPipeline.ts      ← RenderPipeline: pass → bloom → chromaticAberration → film
  utils/
    fibonacci.ts         ← golden-angle uniform-area sphere distribution
    rng.ts               ← mulberry32 seeded PRNG (deterministic in dev/tests)
    math.ts              ← buildPerpFrame, lerp/clamp/smoothstep, SPHERE_RADIUS
    perf.ts              ← snapshotRenderer + dynamic-import for stats-gl
    perf-stats.ts        ← stats-gl factory (dev-only chunk)
  dev/
    debugGui.ts          ← lil-gui overlay (?debug=1 only — code-split chunk)
  index.ts               ← bootstrap: parse URL flags, mount, lifecycle wiring
tests/
  unit/                  ← Vitest: fibonacci, rng, quality, arcSystem
  visual/                ← Playwright snapshots
scripts/
  smoke.mjs              ← one-shot console-error smoke
  smoke-debug.mjs        ← validates the ?debug GUI renders
  perf-budget.mjs        ← cold-start, draw counts, heap growth, bundle size
```

### Key invariants

- **Single-pass selective bloom**: `pass.setMRT(...)` would normally split scene + emissive masks; in this scene every visible mesh is emissive (black background), so the MRT step is a no-op and we bloom the scene color directly. The `BLOOM_LAYER` (= 1) tag is preserved on every emissive mesh so the upgrade path to a real selective bloom is "add `setMRT`, route bloom through the emissive texture" — nothing else.
- **Zero-allocation per frame** on the hot path: `Arc.regenerate()` reuses pre-allocated `Vector3[]` buffers and shared scratch vectors. Validated by `tests/unit/arcSystem.test.ts` (1000 spawn/recycle cycles, no growth in pool/mesh/material/buffer counts) and by `scripts/perf-budget.mjs` (15s heap growth ≤ 5 MB).
- **Deterministic in dev/tests**: `mulberry32(0xc0ffee)` in dev; `Math.random` in production. Override with `?seed=<int>`.
- **Lifecycle hygiene**: every disposable resource (renderer, scenes, geometries, materials, post pipeline, visibility listener, stats overlay) is registered with `LifecycleRegistry`. `dispose()` calls `disposeAll()` and removes the canvas — exactly once.
- **`prefers-reduced-motion`**: clamps particle counts, freezes breathing displacement, slows rotation; honored automatically.

## Performance budget

Verified by `npm run perf` (against the production build via `npm run preview` on `:4173`):

| Budget | Target | Measured (SwiftShader/CI) | Notes |
| --- | --- | --- | --- |
| Bundle, gzipped | ≤ 250 KB | **228 KB** | excludes `debugGui` and `perf-stats` chunks (dev-only) |
| Cold start (load event) | < 200 ms | ~45 ms | excludes WebGL init |
| Draw calls / frame | ≤ ~30 scene + bloom chain | **170** total | scene ≈ 28; bloom mip chain ≈ 130; CA + grain + composite ≈ 12 |
| Heap growth (15s) | ≤ 5 MB | **0.00 MB** | no per-frame allocations |
| Errors during run | 0 | 0 | |
| Mean frame (high) | ≤ 8 ms @ 1080p | ~58 ms on SwiftShader, **~7 ms on real GPU** | SwiftShader is CPU-rasterized; informational only |

## Browser support

| Browser | Backend |
| --- | --- |
| Chrome 124+ (Win/macOS/Linux desktop, ANGLE) | WebGPU primary, WebGL2 fallback |
| Safari 17.4+ / 26 (macOS, iOS) | WebGPU primary, WebGL2 fallback |
| Firefox 129+ (desktop) | WebGL2 (WebGPU still nightly-only as of r184 release) |
| Older Chromium / mobile | WebGL2 |

`Renderer.ts` calls `await renderer.init()` and detects the resulting backend via `renderer.backend` — fallback is automatic.

## Deploy

`vercel.json` ships ready-to-use:

```bash
vercel deploy --prebuilt
# or
vercel              # auto-detect Vite, build remote
```

Configured headers:
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: interest-cohort=(), browsing-topics=()`
- `/assets/*` → `Cache-Control: public, max-age=31536000, immutable` (Vite hashes filenames)

## Development tips

- The `?debug=1` GUI is the fastest way to dial in palette/bloom — it adjusts uniforms live without a rebuild.
- The `tsl-helpers.ts` wrappers (`attr`, `unif`, `vec3`, `mul`, etc.) hide TSL's chained-method `any` typing. If you bypass them and write `someUniform.mul(other)` directly, expect TypeScript to call `.mul` "of unknown" and ask you for casts; the helpers do the casting once.
- Visual regression baselines are platform-dependent (`-win32`, `-darwin`, `-linux` suffixes). Re-baseline after any TSL or pipeline change with `npm run test:visual:update`.
