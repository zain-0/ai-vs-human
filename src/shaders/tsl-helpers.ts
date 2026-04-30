/**
 * TSL-helpers.
 *
 * The TSL type definitions in @types/three are extremely generic, which is
 * great when you're constructing one-off graphs but creates a lot of TS
 * friction inside our reusable shader factories. These helpers wrap the
 * raw TSL primitives and return loosely-typed `TslNode` aliases so the
 * shader graph code reads cleanly. The runtime semantics are unchanged —
 * we still call the same TSL primitives — only the static types are relaxed.
 *
 * Trade-off: we lose some of the strict overload checking that catches e.g.
 * vec3(vec4Node). The shader compiler still catches those at build time
 * with a clear error message ("expected vec3, got vec4"), so the loss is
 * mostly editor-time hints.
 */

import {
  attribute as tslAttribute,
  uniform as tslUniform,
  varyingProperty as tslVaryingProperty,
  vec2 as tslVec2,
  vec3 as tslVec3,
  vec4 as tslVec4,
  float as tslFloat,
  mix as tslMix,
  smoothstep as tslSmoothstep,
  pow as tslPow,
  abs as tslAbs,
  dot as tslDot,
  cross as tslCross,
  length as tslLength,
  normalize as tslNormalize,
  sin as tslSin,
  cos as tslCos,
  fract as tslFract,
  step as tslStep,
  clamp as tslClamp,
  saturate as tslSaturate,
  max as tslMax,
  min as tslMin,
} from 'three/tsl';
import type { Color, Vector2, Vector3, Vector4 } from 'three';

/** Loose type for any TSL node — keeps call sites readable. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TslNode = any;

/** Loose type for any TSL uniform handle (preserves .value setter and Node methods). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TslUniform<TValue> = any & { value: TValue };

export function attr(name: string, type: 'float' | 'vec2' | 'vec3' | 'vec4' = 'float'): TslNode {
  return tslAttribute(name, type) as TslNode;
}

export function unif<TValue>(value: TValue, type?: string): TslUniform<TValue> & TslNode {
  return (type !== undefined
    ? // @ts-expect-error — TSL accepts a type override at runtime
      tslUniform(value, type)
    : tslUniform(value as never)) as TslUniform<TValue> & TslNode;
}

export function unifColor(color: Color): TslUniform<Color> & TslNode {
  return tslUniform(color) as TslUniform<Color> & TslNode;
}

export function unifVec3(v: Vector3): TslUniform<Vector3> & TslNode {
  return tslUniform(v) as TslUniform<Vector3> & TslNode;
}

export function unifVec2(v: Vector2): TslUniform<Vector2> & TslNode {
  return tslUniform(v) as TslUniform<Vector2> & TslNode;
}

export function unifVec4(v: Vector4): TslUniform<Vector4> & TslNode {
  return tslUniform(v) as TslUniform<Vector4> & TslNode;
}

export function unifFloat(value: number): TslUniform<number> & TslNode {
  return tslUniform(value, 'float') as unknown as TslUniform<number> & TslNode;
}

export function vary(type: 'float' | 'vec2' | 'vec3' | 'vec4', name: string): TslNode {
  return tslVaryingProperty(type, name) as TslNode;
}

// Loose-typed wrappers around the math primitives so chained graphs stay
// readable and `as TslNode` casts don't bleed into every call site.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const loose = (...args: any[]) => args;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Anyish = any;

export const vec2: (...args: Anyish[]) => TslNode = (...a) => (tslVec2 as Anyish)(...loose(...a));
export const vec3: (...args: Anyish[]) => TslNode = (...a) => (tslVec3 as Anyish)(...loose(...a));
export const vec4: (...args: Anyish[]) => TslNode = (...a) => (tslVec4 as Anyish)(...loose(...a));
export const float: (v: Anyish) => TslNode = (v) => (tslFloat as Anyish)(v);
export const mix: (a: Anyish, b: Anyish, t: Anyish) => TslNode = (a, b, t) =>
  (tslMix as Anyish)(a, b, t);
export const smoothstep: (e0: Anyish, e1: Anyish, x: Anyish) => TslNode = (e0, e1, x) =>
  (tslSmoothstep as Anyish)(e0, e1, x);
export const pow: (b: Anyish, e: Anyish) => TslNode = (b, e) => (tslPow as Anyish)(b, e);
export const abs: (v: Anyish) => TslNode = (v) => (tslAbs as Anyish)(v);
export const dot: (a: Anyish, b: Anyish) => TslNode = (a, b) => (tslDot as Anyish)(a, b);
export const cross: (a: Anyish, b: Anyish) => TslNode = (a, b) => (tslCross as Anyish)(a, b);
export const length: (v: Anyish) => TslNode = (v) => (tslLength as Anyish)(v);
export const normalize: (v: Anyish) => TslNode = (v) => (tslNormalize as Anyish)(v);
export const sin: (v: Anyish) => TslNode = (v) => (tslSin as Anyish)(v);
export const cos: (v: Anyish) => TslNode = (v) => (tslCos as Anyish)(v);
export const fract: (v: Anyish) => TslNode = (v) => (tslFract as Anyish)(v);
export const step: (edge: Anyish, x: Anyish) => TslNode = (edge, x) =>
  (tslStep as Anyish)(edge, x);
export const clamp: (x: Anyish, lo: Anyish, hi: Anyish) => TslNode = (x, lo, hi) =>
  (tslClamp as Anyish)(x, lo, hi);
export const saturate: (v: Anyish) => TslNode = (v) => (tslSaturate as Anyish)(v);
export const max: (a: Anyish, b: Anyish) => TslNode = (a, b) => (tslMax as Anyish)(a, b);
export const min: (a: Anyish, b: Anyish) => TslNode = (a, b) => (tslMin as Anyish)(a, b);
