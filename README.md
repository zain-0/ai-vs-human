# Energy Sphere

WebGPU-first energy sphere visualization with selective bloom, GPU-resident particles, and parametric arc tubes. Falls back to WebGL2 automatically.

## Stack

- Three.js r184+ (WebGPURenderer, TSL shaders)
- Vite 8 + TypeScript 6 (strict, `noUncheckedIndexedAccess`)
- `RenderPipeline` from `three/tsl/display` with MRT-based selective bloom
- Vitest (unit) + Playwright (visual regression)

## Quick start

```bash
npm install
npm run dev          # start dev server at http://localhost:5173
npm run build        # production build to /dist
npm run preview      # preview the production build
npm test             # run unit tests
npm run test:visual  # run Playwright visual regression
```

## URL flags

- `?debug=1` — enable dev overlay (lil-gui), expose `window.__energySphere`, log timings
- `?tier=low|medium|high` — force a quality tier (default: auto-detect)
- `?mode=ambient` — disable arcs, render only the soft pulsing core + particles

## Public API

```ts
import { EnergySphere } from './src/core/EnergySphere';

const sphere = new EnergySphere(document.getElementById('canvas-mount')!, {
  tier: 'auto',
  mode: 'full',
  palette: { particleInner: '#00d4ff', particleOuter: '#6a3fff' },
  reactToPointer: true,
  onReady: () => {},
  onTierChange: (tier) => {},
});

await sphere.start();
sphere.setTier('low');
sphere.dispose();
```

## Architecture

See `.cursor/plans/webgl-energy-sphere_*.plan.md` for the full architectural
contract. Key invariants:

- Single-render selective bloom via MRT (`pass.setMRT({ output, bloomIntensity })`).
- All emissive meshes on layer 1 with `bloomIntensity = 1.0`.
- Arc tubes are parametric: 1D position attribute + vertex-shader Frenet frame.
- All resources go through `LifecycleRegistry`; one `disposeAll()` on unmount.
- Visibility API pauses the render loop; `prefers-reduced-motion` clamps motion.

## Performance budget

- Frame time: < 8 ms @ 1080p high tier
- Draw calls: ≤ 30 at steady state
- GPU memory: ≤ 80 MB
- JS heap: < 40 MB steady-state, no growth over 10 min
- Bundle: < 250 KB gzip
- Cold start: < 200 ms to first frame

## Deploy

Vercel auto-detects Vite. Push to `main`, or:

```bash
vercel deploy --prebuilt
```
