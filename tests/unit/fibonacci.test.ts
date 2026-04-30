/**
 * Fibonacci sphere distribution — uniform-area Monte Carlo bin test.
 *
 * Bin the unit sphere by latitude (10 equal-area zones via z = 1 - 2k/N)
 * and assert each bin's count is within ±10% of the expected uniform count.
 * Uniform-area binning is critical: latitude bins of equal angular width
 * would not have equal area, and a "uniform" distribution would naturally
 * underfill polar bins and overfill equatorial ones.
 */

import { describe, expect, it } from 'vitest';
import { fibonacciSphere } from '../../src/utils/fibonacci';

describe('fibonacciSphere', () => {
  it('writes count*3 floats', () => {
    const N = 100;
    const out = fibonacciSphere(N);
    expect(out.length).toBe(N * 3);
  });

  it('throws if output buffer is too small', () => {
    expect(() => fibonacciSphere(10, 1, new Float32Array(20))).toThrow();
  });

  it('places every point on the unit sphere (radius=1)', () => {
    const N = 500;
    const out = fibonacciSphere(N);
    let maxErr = 0;
    for (let i = 0; i < N; i++) {
      const x = out[i * 3]!;
      const y = out[i * 3 + 1]!;
      const z = out[i * 3 + 2]!;
      const r2 = x * x + y * y + z * z;
      maxErr = Math.max(maxErr, Math.abs(r2 - 1));
    }
    // Float32 round-off keeps r^2 ~ 1 to within 1e-5.
    expect(maxErr).toBeLessThan(1e-5);
  });

  it('scales by radius', () => {
    const out = fibonacciSphere(50, 7);
    for (let i = 0; i < 50; i++) {
      const x = out[i * 3]!;
      const y = out[i * 3 + 1]!;
      const z = out[i * 3 + 2]!;
      const r = Math.sqrt(x * x + y * y + z * z);
      expect(r).toBeCloseTo(7, 3);
    }
  });

  it('distributes points uniformly across equal-area latitude bins (±10% tolerance)', () => {
    const N = 5000;
    const BINS = 10;
    const out = fibonacciSphere(N);

    // Equal-area bins: divide z = [-1, 1] into BINS slices. Each slice has
    // the same surface area on a unit sphere (Archimedes' hat-box theorem).
    const counts = new Array<number>(BINS).fill(0);
    for (let i = 0; i < N; i++) {
      const z = out[i * 3 + 1]!; // y is the polar axis in our impl
      // Map z in [-1, 1] -> bin in [0, BINS).
      let idx = Math.floor(((z + 1) / 2) * BINS);
      if (idx >= BINS) idx = BINS - 1;
      if (idx < 0) idx = 0;
      counts[idx]!++;
    }

    const expected = N / BINS;
    for (const c of counts) {
      const dev = Math.abs(c - expected) / expected;
      expect(dev).toBeLessThan(0.1);
    }
  });

  it('does not produce duplicate points', () => {
    const N = 200;
    const out = fibonacciSphere(N);
    const seen = new Set<string>();
    for (let i = 0; i < N; i++) {
      const key = `${out[i * 3]!.toFixed(5)}|${out[i * 3 + 1]!.toFixed(5)}|${out[i * 3 + 2]!.toFixed(5)}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });
});
