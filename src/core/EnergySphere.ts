/**
 * EnergySphere — public API surface.
 *
 * Owns the renderer, scene, post pipeline, lifecycle registry, and animation
 * loop. Consumers mount one of these to a target element and call start().
 *
 * NOTE: this file is the high-level orchestrator and intentionally thin.
 * Real work happens in /core (renderer, lifecycle, quality), /scene
 * (composition), and /post (pipeline). See plan for module boundaries.
 */

export type Tier = 'low' | 'medium' | 'high';
export type TierOption = Tier | 'auto';
export type Mode = 'full' | 'ambient';

export interface Palette {
  particleInner: string;
  particleOuter: string;
  coreHot: string;
  coreMid: string;
  arcCore: string;
  arcGlow: string;
}

export interface RotationOptions {
  x: number;
  y: number;
}

export interface EnergySphereOptions {
  tier?: TierOption;
  mode?: Mode;
  palette?: Partial<Palette>;
  rotation?: Partial<RotationOptions>;
  reactToPointer?: boolean;
  debug?: boolean;
  onReady?: () => void;
  onTierChange?: (tier: Tier) => void;
  onError?: (error: unknown) => void;
}

export const DEFAULT_PALETTE: Palette = {
  particleInner: '#00d4ff',
  particleOuter: '#6a3fff',
  coreHot: '#ffffff',
  coreMid: '#ff5ce0',
  arcCore: '#ffffff',
  arcGlow: '#5a3fff',
};

export const DEFAULT_ROTATION: RotationOptions = {
  x: 0.0,
  y: 0.05,
};

/**
 * Stub. Will be replaced with the full implementation in the core-infra and
 * public-api passes (see plan). Kept here so src/index.ts compiles.
 */
export class EnergySphere {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  constructor(_target: HTMLElement, _options: EnergySphereOptions = {}) {
    // intentionally empty — real init lives in core-infra pass
  }

  async start(): Promise<void> {
    throw new Error('EnergySphere.start() not yet implemented');
  }

  setTier(_tier: Tier): void {
    // implemented in core-infra pass
  }

  dispose(): void {
    // implemented in core-infra pass
  }
}
