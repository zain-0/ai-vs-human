/**
 * QualityManager — tier resolution and runtime adaptive downgrade.
 *
 * Validates:
 *  - resolveTier respects explicit tier and falls back to detect for 'auto'.
 *  - QualitySampler downgrades exactly once per sustained over-budget window.
 *  - QualitySampler refuses to downgrade below 'low'.
 *  - QualitySampler resets sustain timer when frames recover.
 *  - QualitySampler does NOT downgrade until the rolling buffer is full
 *    (60 samples) — protects against single-frame stalls at startup.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  detectTier,
  resolveTier,
  QualitySampler,
  TIERS,
  type Tier,
} from '../../src/core/QualityManager';

describe('detectTier', () => {
  it('returns "low" for low-memory mobile devices', () => {
    const t = detectTier({
      isWebGPU: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 11) Mobile',
      deviceMemoryGB: 2,
    });
    expect(t).toBe('low');
  });

  it('returns "medium" for standard mobile', () => {
    const t = detectTier({
      isWebGPU: false,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)',
      deviceMemoryGB: 6,
      hardwareConcurrency: 6,
    });
    expect(t).toBe('medium');
  });

  it('returns "medium" for desktop without WebGPU and few cores', () => {
    const t = detectTier({
      isWebGPU: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
      hardwareConcurrency: 4,
    });
    expect(t).toBe('medium');
  });

  it('returns "high" for desktop with WebGPU', () => {
    const t = detectTier({
      isWebGPU: true,
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)',
      hardwareConcurrency: 12,
    });
    expect(t).toBe('high');
  });
});

describe('resolveTier', () => {
  it('honors explicit tier choice', () => {
    const cfg = resolveTier('low', { isWebGPU: true });
    expect(cfg.tier).toBe('low');
    expect(cfg).toBe(TIERS.low);
  });

  it('runs detection for "auto"', () => {
    const cfg = resolveTier('auto', { isWebGPU: true, userAgent: 'desktop', hardwareConcurrency: 8 });
    expect(cfg.tier).toBe('high');
  });
});

describe('QualitySampler', () => {
  it('does NOT downgrade until 60 frames have been sampled', () => {
    const onDowngrade = vi.fn();
    const sampler = new QualitySampler('high', onDowngrade);
    // Push 50 frames of catastrophically slow timings — should still not fire.
    for (let i = 0; i < 50; i++) sampler.sample(100, i * 16);
    expect(onDowngrade).not.toHaveBeenCalled();
  });

  it('downgrades after sustained 1.5x over-budget for >2s', () => {
    const onDowngrade = vi.fn();
    const sampler = new QualitySampler('high', onDowngrade);
    const target = TIERS.high.targetFrameMs; // ~16.67 ms
    const overBudget = target * 2; // ~33 ms
    let now = 0;
    // Fill the buffer (60 samples) to enable downgrade logic.
    for (let i = 0; i < 60; i++) {
      sampler.sample(overBudget, now);
      now += target;
    }
    expect(onDowngrade).not.toHaveBeenCalled();
    // Sustain over-budget long enough for the 2s window to elapse, measured
    // from when the buffer first filled (at now ~ 60*target).
    while (now < 60 * target + 2500) {
      sampler.sample(overBudget, now);
      now += target;
    }
    expect(onDowngrade).toHaveBeenCalledTimes(1);
    expect(onDowngrade).toHaveBeenCalledWith('medium');
    expect(sampler.tier).toBe('medium');
  });

  it('resets the sustain timer when frame times recover', () => {
    const onDowngrade = vi.fn();
    const sampler = new QualitySampler('high', onDowngrade);
    const target = TIERS.high.targetFrameMs;
    let now = 0;
    // Fill buffer with a mix that keeps median below 1.5x budget.
    for (let i = 0; i < 60; i++) {
      sampler.sample(target * 0.9, now);
      now += target;
    }
    // Now over-budget for 1 second.
    for (let i = 0; i < 60; i++) {
      sampler.sample(target * 2, now);
      now += target;
    }
    // Recover for 1 second.
    for (let i = 0; i < 60; i++) {
      sampler.sample(target * 0.9, now);
      now += target;
    }
    expect(onDowngrade).not.toHaveBeenCalled();
  });

  it('refuses to downgrade below "low"', () => {
    const onDowngrade = vi.fn();
    const sampler = new QualitySampler('low', onDowngrade);
    const target = TIERS.low.targetFrameMs;
    let now = 0;
    for (let i = 0; i < 60; i++) {
      sampler.sample(target * 5, now);
      now += target;
    }
    while (now < 5000) {
      sampler.sample(target * 5, now);
      now += target;
    }
    expect(onDowngrade).not.toHaveBeenCalled();
    expect(sampler.tier).toBe('low');
  });

  it('downgrades through tiers one step at a time, never skipping', () => {
    const tiers: Tier[] = [];
    const onDowngrade = vi.fn((t: Tier) => tiers.push(t));
    const sampler = new QualitySampler('high', onDowngrade);

    const drive = (current: Tier): void => {
      const target = TIERS[current].targetFrameMs;
      let now = 0;
      for (let i = 0; i < 200; i++) {
        sampler.sample(target * 2, now);
        now += target;
      }
    };

    drive('high');
    drive(sampler.tier);

    // After two sustained over-budget windows, we should have stepped
    // high -> medium -> low.
    expect(tiers).toEqual(['medium', 'low']);
    expect(sampler.tier).toBe('low');
  });

  it('setTier resets buffer and over-budget timer', () => {
    const onDowngrade = vi.fn();
    const sampler = new QualitySampler('high', onDowngrade);
    const target = TIERS.high.targetFrameMs;
    let now = 0;
    for (let i = 0; i < 60; i++) {
      sampler.sample(target * 2, now);
      now += target;
    }
    sampler.setTier('medium');
    // After setTier, we need a fresh 60 samples to even consider downgrade.
    sampler.sample(target * 2, now);
    expect(onDowngrade).not.toHaveBeenCalled();
  });
});
