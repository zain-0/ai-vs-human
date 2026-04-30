/**
 * Mulberry32 RNG — determinism, range, and uniformity sanity.
 *
 * Determinism is the critical property: the same seed must produce the
 * exact same sequence across runs and across processes, which is what
 * Playwright visual regression relies on.
 */

import { describe, expect, it } from 'vitest';
import { mulberry32, range, randint } from '../../src/utils/rng';

describe('mulberry32', () => {
  it('produces identical sequences for identical seeds', () => {
    const a = mulberry32(0xc0ffee);
    const b = mulberry32(0xc0ffee);
    for (let i = 0; i < 100; i++) {
      expect(a()).toBe(b());
    }
  });

  it('produces different sequences for different seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(2);
    let differ = 0;
    for (let i = 0; i < 100; i++) {
      if (a() !== b()) differ++;
    }
    // All 100 should differ; allow a couple of incidental collisions.
    expect(differ).toBeGreaterThanOrEqual(98);
  });

  it('returns values in [0, 1)', () => {
    const r = mulberry32(42);
    for (let i = 0; i < 10000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('passes a coarse uniformity check (10 bins, ±5% over 100k samples)', () => {
    const r = mulberry32(0xdeadbeef);
    const BINS = 10;
    const N = 100000;
    const counts = new Array<number>(BINS).fill(0);
    for (let i = 0; i < N; i++) {
      let idx = Math.floor(r() * BINS);
      if (idx >= BINS) idx = BINS - 1;
      counts[idx]!++;
    }
    const expected = N / BINS;
    for (const c of counts) {
      const dev = Math.abs(c - expected) / expected;
      expect(dev).toBeLessThan(0.05);
    }
  });

  it('first 5 outputs of seed=1 are stable (regression vector)', () => {
    // If this snapshot ever changes, every existing visual regression
    // baseline becomes invalid — that is the point.
    const r = mulberry32(1);
    const seq = Array.from({ length: 5 }, () => r());
    expect(seq).toEqual([
      0.6270739405881613,
      0.002735721180215478,
      0.5274470399599522,
      0.9810509674716741,
      0.9683778982143849,
    ]);
  });
});

describe('range / randint helpers', () => {
  it('range stays within [min, max)', () => {
    const r = mulberry32(123);
    for (let i = 0; i < 1000; i++) {
      const v = range(r, -3, 7);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(7);
    }
  });

  it('randint stays within [min, max] inclusive and emits both endpoints', () => {
    const r = mulberry32(42);
    let sawMin = false;
    let sawMax = false;
    for (let i = 0; i < 5000; i++) {
      const v = randint(r, 0, 5);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(5);
      if (v === 0) sawMin = true;
      if (v === 5) sawMax = true;
    }
    expect(sawMin).toBe(true);
    expect(sawMax).toBe(true);
  });
});
