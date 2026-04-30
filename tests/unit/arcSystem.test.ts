/**
 * ArcSystem — pool integrity and zero-allocation lifecycle stress.
 *
 * The big invariant we care about: 1000 spawn/recycle cycles must not grow
 * the pool, the per-arc mesh count, the per-arc material count, or the
 * per-arc curve point array length. If any of these drift, we have a leak
 * and the renderer.info will eventually drift past the draw-call budget.
 *
 * We do NOT need a real renderer for this test — Arc/ArcSystem only build
 * Three.js Object3D + NodeMaterial graphs (no GL compile). happy-dom is
 * sufficient as a JS environment.
 */

import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';

import { ArcSystem } from '../../src/scene/ArcSystem';
import { TIERS } from '../../src/core/QualityManager';
import { mulberry32 } from '../../src/utils/rng';

describe('ArcSystem lifecycle', () => {
  it('initializes a pool of cfg.arcCount arcs with the right mesh stack', () => {
    const cfg = TIERS.high;
    const sys = new ArcSystem({
      config: cfg,
      sphereRadius: 1.5,
      origin: new Vector3(0, 0, 0),
      rng: mulberry32(1),
    });
    expect(sys.pool.length).toBe(cfg.arcCount);
    for (const arc of sys.pool) {
      expect(arc.meshes.length).toBe(cfg.arcLayerStack);
      expect(arc.uniforms.length).toBe(cfg.arcLayerStack);
      expect(arc.isAlive).toBe(false);
    }
    sys.dispose();
  });

  it('respawns dead arcs deterministically when seeded with the same RNG', () => {
    const cfg = TIERS.medium;
    const make = (): ArcSystem =>
      new ArcSystem({
        config: cfg,
        sphereRadius: 1.5,
        origin: new Vector3(),
        rng: mulberry32(7),
      });
    const a = make();
    const b = make();
    a.start(0);
    b.start(0);
    // Drive 100 frames at 60fps for both.
    for (let f = 0; f < 100; f++) {
      const t = f / 60;
      a.update(t);
      b.update(t);
    }
    // Determinism: at the same simulated time, every arc has identical
    // first-curve-point coordinates.
    for (let i = 0; i < a.pool.length; i++) {
      const pa = a.pool[i]!.uniforms[0]!.curvePoints[0]!;
      const pb = b.pool[i]!.uniforms[0]!.curvePoints[0]!;
      expect(pa.x).toBe(pb.x);
      expect(pa.y).toBe(pb.y);
      expect(pa.z).toBe(pb.z);
    }
    a.dispose();
    b.dispose();
  });

  it('does not grow pool/mesh/material counts over 1000 spawn-recycle cycles', () => {
    const cfg = TIERS.medium;
    const sys = new ArcSystem({
      config: cfg,
      sphereRadius: 1.5,
      origin: new Vector3(),
      rng: mulberry32(0xc0ffee),
      // Aggressive lifetime to force lots of recycles per simulated second.
      lifetimeRange: [0.05, 0.08],
    });

    sys.start(0);

    const initialPoolLen = sys.pool.length;
    const initialMeshTotal = sys.pool.reduce((acc, a) => acc + a.meshes.length, 0);
    const initialUniformTotal = sys.pool.reduce((acc, a) => acc + a.uniforms.length, 0);
    const initialPointBufferLen = sys.pool.reduce(
      (acc, a) => acc + (a.uniforms[0]?.curvePoints.length ?? 0),
      0,
    );
    const initialGroupChildren = sys.group.children.length;

    // Drive 1000 simulated frames at high arc-cycle rate.
    let recycles = 0;
    for (let f = 0; f < 1000; f++) {
      const t = f * 0.05;
      // Track recycles by sampling each arc's alive flag transitions.
      const beforeAlive = sys.pool.map((a) => a.isAlive);
      sys.update(t);
      for (let i = 0; i < sys.pool.length; i++) {
        if (beforeAlive[i] && !sys.pool[i]!.isAlive) recycles++;
      }
    }

    // Sanity: at least the pool went through several full cycles of
    // life/death. Without this, the test isn't actually exercising the
    // recycle path.
    expect(recycles).toBeGreaterThan(cfg.arcCount * 5);

    expect(sys.pool.length).toBe(initialPoolLen);
    const finalMeshTotal = sys.pool.reduce((acc, a) => acc + a.meshes.length, 0);
    const finalUniformTotal = sys.pool.reduce((acc, a) => acc + a.uniforms.length, 0);
    const finalPointBufferLen = sys.pool.reduce(
      (acc, a) => acc + (a.uniforms[0]?.curvePoints.length ?? 0),
      0,
    );
    expect(finalMeshTotal).toBe(initialMeshTotal);
    expect(finalUniformTotal).toBe(initialUniformTotal);
    expect(finalPointBufferLen).toBe(initialPointBufferLen);
    expect(sys.group.children.length).toBe(initialGroupChildren);

    sys.dispose();
  });

  it('dispose() empties the pool and disposes meshes', () => {
    const cfg = TIERS.high;
    const sys = new ArcSystem({
      config: cfg,
      sphereRadius: 1.5,
      origin: new Vector3(),
      rng: mulberry32(1),
    });
    expect(sys.pool.length).toBe(cfg.arcCount);
    sys.dispose();
    expect(sys.pool.length).toBe(0);
  });
});
