/**
 * Fibonacci sphere distribution.
 *
 * Generates `count` points uniformly distributed across the surface of a
 * unit sphere using the golden-angle spiral. This produces near-uniform
 * area density without the pole pinching of latitude/longitude grids.
 *
 *   theta_i  = i * (golden_angle)              azimuth
 *   y_i      = 1 - 2 * (i + 0.5) / count       latitude (cos of polar angle)
 *   r_i      = sqrt(1 - y_i^2)
 *   x_i      = r_i * cos(theta_i)
 *   z_i      = r_i * sin(theta_i)
 *
 * Output is written into a flat Float32Array of length count*3 (xyz xyz...).
 * No allocation per point — caller can reuse the buffer.
 *
 * Pass `radius` to scale; default is unit sphere.
 *
 * Reference: Vogel, "A Better Way to Construct the Sunflower Head" (1979).
 */

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

export function fibonacciSphere(
  count: number,
  radius = 1,
  out: Float32Array = new Float32Array(count * 3),
): Float32Array {
  if (out.length < count * 3) {
    throw new Error(
      `[fibonacci] output buffer too small: need ${count * 3}, got ${out.length}`,
    );
  }

  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = GOLDEN_ANGLE * i;
    const x = r * Math.cos(theta);
    const z = r * Math.sin(theta);
    const o = i * 3;
    out[o] = x * radius;
    out[o + 1] = y * radius;
    out[o + 2] = z * radius;
  }

  return out;
}

/**
 * Pick a single random point on a sphere of given radius.
 * Uses the same uniform-area distribution as `fibonacciSphere` but seeded by
 * `rng()` for one-shot picks (e.g. arc endpoints).
 *
 * Writes into `out` and returns it. If `out` is omitted, allocates [x,y,z].
 */
export function randomPointOnSphere(
  rng: () => number,
  radius = 1,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  const u = rng() * 2 - 1;
  const theta = rng() * Math.PI * 2;
  const r = Math.sqrt(Math.max(0, 1 - u * u));
  out[0] = r * Math.cos(theta) * radius;
  out[1] = u * radius;
  out[2] = r * Math.sin(theta) * radius;
  return out;
}
