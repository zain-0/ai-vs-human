/**
 * Seeded pseudo-random number generator.
 *
 * Uses the mulberry32 algorithm: 32-bit state, ~2^32 period, fast, suitable
 * for visual jitter and procedural distribution. NOT cryptographic.
 *
 * Why a seeded RNG: in DEV (`import.meta.env.DEV`) we use a fixed seed so
 * Playwright visual regression snapshots are pixel-identical run to run.
 * In production we seed from `Date.now() ^ Math.random()` so visitors see
 * organic variation.
 */

export type RngFn = () => number;

/**
 * Returns a deterministic [0,1) generator seeded by `seed` (uint32).
 *
 * Implementation note: the bitwise dance keeps everything in i32 range;
 * the final `>>> 0` converts to u32 before scaling to [0,1).
 */
export function mulberry32(seed: number): RngFn {
  let state = seed >>> 0;
  return function rng(): number {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Build an RNG appropriate for the runtime: deterministic in dev, organic in
 * prod. Pass `forceSeed` to override (e.g. tests that want determinism in
 * production builds).
 */
export function createRng(forceSeed?: number): RngFn {
  const isDev = typeof import.meta !== 'undefined' && import.meta.env?.DEV === true;
  if (forceSeed !== undefined) return mulberry32(forceSeed);
  if (isDev) return mulberry32(0xc0ffee);
  return Math.random;
}

/**
 * Convenience: returns a float in [min, max).
 */
export function range(rng: RngFn, min: number, max: number): number {
  return min + rng() * (max - min);
}

/**
 * Convenience: returns an integer in [min, max] inclusive.
 */
export function randint(rng: RngFn, min: number, max: number): number {
  return Math.floor(min + rng() * (max - min + 1));
}
