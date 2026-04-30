/**
 * Layer assignments.
 *
 * Layer 0: scene default (non-emissive UI props would go here in the future).
 * Layer 1: emissive elements that contribute to bloom (particles, arcs, core).
 *
 * The post pipeline doesn't actually filter by layer — selective bloom is
 * implemented via MRT (each material writes to an `emissive` output that
 * the bloom node samples). The layer constant is kept for two reasons:
 *
 *   1. Easy debugging: toggle camera.layers to inspect emissive-only render.
 *   2. Forward-compat: if the spec evolves to a layer-darkening fallback for
 *      WebGL2 paths that lack MRT support, we already tag everything.
 */

export const BLOOM_LAYER = 1;
