/**
 * Quality manager.
 *
 * Owns three preset tiers (low / medium / high) and a runtime adaptive
 * downgrade: a 60-frame rolling median of frame time, sampled every frame.
 * If the median exceeds 1.5x the tier's target frame time for >2s, downgrade
 * one step. Never auto-upgrades — that would oscillate when the user briefly
 * stalls the page (alt-tab, window focus loss, GC pause, etc).
 *
 * detectTier() runs ONCE at init. The runtime sampler can fire a callback
 * later if conditions degrade.
 */

export type Tier = 'low' | 'medium' | 'high';

export interface QualityConfig {
  tier: Tier;
  particleCount: number;
  arcCount: number;
  arcSegments: number;
  arcLayerStack: 1 | 2 | 3;
  bloomResDivisor: 1 | 2 | 4;
  bloomStrength: number;
  bloomRadius: number;
  bloomThreshold: number;
  postChromatic: boolean;
  postGrain: boolean;
  dprCap: number;
  /** Target frame time in ms (1000/targetFps). */
  targetFrameMs: number;
}

export const TIERS: Record<Tier, QualityConfig> = {
  low: {
    tier: 'low',
    particleCount: 1536,
    arcCount: 4,
    arcSegments: 14,
    arcLayerStack: 2,
    bloomResDivisor: 4,
    bloomStrength: 1.1,
    bloomRadius: 0.6,
    bloomThreshold: 0.0,
    postChromatic: false,
    postGrain: false,
    dprCap: 1.0,
    targetFrameMs: 1000 / 30,
  },
  medium: {
    tier: 'medium',
    particleCount: 3072,
    arcCount: 6,
    arcSegments: 18,
    arcLayerStack: 3,
    bloomResDivisor: 2,
    bloomStrength: 1.3,
    bloomRadius: 0.7,
    bloomThreshold: 0.0,
    postChromatic: true,
    postGrain: true,
    dprCap: 1.5,
    targetFrameMs: 1000 / 60,
  },
  high: {
    tier: 'high',
    particleCount: 4096,
    arcCount: 8,
    arcSegments: 22,
    arcLayerStack: 3,
    bloomResDivisor: 1,
    bloomStrength: 1.5,
    bloomRadius: 0.75,
    bloomThreshold: 0.0,
    postChromatic: true,
    postGrain: true,
    dprCap: 2.0,
    targetFrameMs: 1000 / 60,
  },
};

const TIER_ORDER: Tier[] = ['low', 'medium', 'high'];

export interface DetectInput {
  isWebGPU: boolean;
  userAgent?: string;
  deviceMemoryGB?: number;
  hardwareConcurrency?: number;
}

export function detectTier(input: DetectInput): Tier {
  const ua = input.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const mem =
    input.deviceMemoryGB ??
    (typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory : undefined) ??
    4;
  const cores =
    input.hardwareConcurrency ??
    (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) ??
    4;
  const isMobile = /Mobi|Android|iPhone|iPad/i.test(ua);

  if (isMobile && mem <= 4) return 'low';
  if (isMobile) return 'medium';
  if (!input.isWebGPU && cores < 8) return 'medium';
  return 'high';
}

/**
 * Resolve user-facing tier option ('auto' | Tier) into a concrete config.
 */
export function resolveTier(tier: Tier | 'auto', detectArgs: DetectInput): QualityConfig {
  const concrete = tier === 'auto' ? detectTier(detectArgs) : tier;
  return TIERS[concrete];
}

/**
 * Runtime adaptive sampler. Records frame times in a circular buffer of 60
 * samples, computes a median every frame (cheap on n=60), and triggers a
 * downgrade if the median exceeds 1.5x target for >2s.
 */
export class QualitySampler {
  private readonly buf = new Float32Array(60);
  private idx = 0;
  private filled = 0;
  private overBudgetSinceMs = 0;
  /** Latency window (ms) the median must exceed budget continuously before downgrading. */
  private readonly sustainMs = 2000;
  /** Multiplier on targetFrameMs above which the median is "over budget." */
  private readonly overBudgetFactor = 1.5;
  private currentTier: Tier;

  constructor(initialTier: Tier, private readonly onDowngrade: (tier: Tier) => void) {
    this.currentTier = initialTier;
  }

  get tier(): Tier {
    return this.currentTier;
  }

  setTier(tier: Tier): void {
    this.currentTier = tier;
    this.idx = 0;
    this.filled = 0;
    this.overBudgetSinceMs = 0;
  }

  /**
   * Push a single frame time (ms) and consider downgrading.
   * @param frameMs — measured frame time
   * @param nowMs — high-res timestamp (e.g. performance.now())
   */
  sample(frameMs: number, nowMs: number): void {
    this.buf[this.idx] = frameMs;
    this.idx = (this.idx + 1) % this.buf.length;
    if (this.filled < this.buf.length) this.filled++;
    if (this.filled < this.buf.length) return;

    const target = TIERS[this.currentTier].targetFrameMs;
    const budget = target * this.overBudgetFactor;
    const median = quickMedian(this.buf);

    if (median > budget) {
      if (this.overBudgetSinceMs === 0) {
        this.overBudgetSinceMs = nowMs;
      } else if (nowMs - this.overBudgetSinceMs >= this.sustainMs) {
        this.tryDowngrade();
      }
    } else {
      this.overBudgetSinceMs = 0;
    }
  }

  private tryDowngrade(): void {
    const i = TIER_ORDER.indexOf(this.currentTier);
    if (i <= 0) {
      this.overBudgetSinceMs = 0;
      return;
    }
    const next = TIER_ORDER[i - 1];
    if (!next) return;
    this.setTier(next);
    this.onDowngrade(next);
  }
}

/**
 * Median of a Float32Array via a copy-and-sort. n=60 means ~60 ops per
 * sample; cheaper than maintaining an order-statistic tree.
 */
function quickMedian(buf: Float32Array): number {
  const sorted = Array.from(buf).sort((a, b) => a - b);
  const n = sorted.length;
  const mid = n >> 1;
  if ((n & 1) === 1) return sorted[mid] ?? 0;
  const lo = sorted[mid - 1] ?? 0;
  const hi = sorted[mid] ?? 0;
  return (lo + hi) * 0.5;
}
