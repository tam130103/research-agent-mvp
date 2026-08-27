import { describe, it, expect } from 'vitest';
import { detectSignalFromEvidence, calculateSeverity, SIGNAL_RULES } from '../../src/agent/rules/signal-rules.js';
import type { EvidenceItem } from '../../src/agent/state.js';

function mkEvidence(overrides: Partial<EvidenceItem> & { claim: string; confidence: number }): EvidenceItem {
  return {
    sourceTitle: 'TechCrunch AI',
    sourceUrl: 'https://example.com/a',
    ...overrides,
  };
}

describe('calculateSeverity', () => {
  it('maps thresholds correctly', () => {
    expect(calculateSeverity(0.90)).toBe('critical');
    expect(calculateSeverity(0.85)).toBe('critical');
    expect(calculateSeverity(0.80)).toBe('high');
    expect(calculateSeverity(0.75)).toBe('high');
    expect(calculateSeverity(0.70)).toBe('medium');
    expect(calculateSeverity(0.65)).toBe('medium');
    expect(calculateSeverity(0.64)).toBe('low');
  });
});

describe('detectSignalFromEvidence (Day 6-8 regression)', () => {
  it('returns null for non-trend intent', () => {
    const ev = [mkEvidence({ claim: 'investment funding surge $10M', confidence: 0.9 }), mkEvidence({ claim: 'venture capital growth', confidence: 0.88 })];
    expect(detectSignalFromEvidence(ev, 'general_research', 'query')).toBeNull();
    expect(detectSignalFromEvidence(ev, null, 'query')).toBeNull();
    expect(detectSignalFromEvidence(ev, 'unknown', 'query')).toBeNull();
  });

  it('returns null when evidence <2 (triple-gate)', () => {
    const ev = [mkEvidence({ claim: 'investment $5B billion surge', confidence: 0.95 })];
    expect(detectSignalFromEvidence(ev, 'trend_analysis', 'q')).toBeNull();
  });

  it('suppresses near-miss below thresholds 0.70 top / 0.65 avg', () => {
    const ev = [
      mkEvidence({ claim: 'investment billion funding $1B', confidence: 0.69 }),
      mkEvidence({ claim: 'venture capital growth', confidence: 0.68 }),
    ];
    expect(detectSignalFromEvidence(ev, 'trend_analysis', 'q')).toBeNull();
    const ev2 = [
      mkEvidence({ claim: 'investment billion', confidence: 0.71 }),
      mkEvidence({ claim: 'other', confidence: 0.50 }),
    ];
    // avg = 0.605 <0.65 -> suppressed
    expect(detectSignalFromEvidence(ev2, 'trend_analysis', 'q')).toBeNull();
  });

  it('detects investment trend with high severity and financial metric extraction', () => {
    const ev = [
      mkEvidence({ claim: 'Venture funding surged 40% YoY to $12.5 billion in AI startups', confidence: 0.88 }),
      mkEvidence({ claim: 'Enterprise adoption shows market shift with 30% growth', confidence: 0.82 }),
    ];
    const sig = detectSignalFromEvidence(ev, 'trend_analysis', 'funding trends');
    expect(sig).not.toBeNull();
    expect(sig!.category).toBe('Venture Capital & Investment Trend');
    expect(sig!.severity).toMatch(/high|critical/);
    // 0.6*0.88 +0.4*0.85 +0.05 = 0.918 -> critical? check cap 0.99
    expect(sig!.score).toBeGreaterThan(0.85);
    expect(sig!.title).toContain('Dòng vốn');
  });

  it('weights primary evidence 3x vs secondary 1x', () => {
    const evPrimaryMatch = [
      mkEvidence({ claim: 'breakthrough sub-250ms latency milestone architectures', confidence: 0.90 }),
      mkEvidence({ claim: 'unrelated text without keywords', confidence: 0.85 }),
    ];
    const sig1 = detectSignalFromEvidence(evPrimaryMatch, 'trend_analysis', 'q');
    expect(sig1?.category).toBe('Technological Breakthrough');

    const evSecondaryOnly = [
      mkEvidence({ claim: 'generic market update with no keywords', confidence: 0.90 }),
      mkEvidence({ claim: 'investment billion funding $2B surge', confidence: 0.85 }),
    ];
    // primary has 0 matches, secondary has matches -> still triggers but weaker? Should match investment rule with score 1
    const sig2 = detectSignalFromEvidence(evSecondaryOnly, 'trend_analysis', 'q');
    // may still match secondary but primary weighted logic should still find rule
    expect(sig2).not.toBeNull();
  });

  it('generates deterministic title from sourceTitle when available', () => {
    const ev = [
      mkEvidence({ claim: 'investment $3B billion funding surge', sourceTitle: 'VentureBeat AI Funding Round', confidence: 0.88 }),
      mkEvidence({ claim: 'market shift enterprise adoption', confidence: 0.80 }),
    ];
    const sig = detectSignalFromEvidence(ev, 'trend_analysis', 'q');
    expect(sig!.title).toContain('VentureBeat');
  });

  it('caps score at 0.99', () => {
    const ev = [
      mkEvidence({ claim: 'investment billion $100B', confidence: 0.99 }),
      mkEvidence({ claim: 'investment billion venture capital', confidence: 0.99 }),
    ];
    const sig = detectSignalFromEvidence(ev, 'trend_analysis', 'q');
    expect(sig!.score).toBeLessThanOrEqual(0.99);
  });

  it('returns null when no rule keywords match', () => {
    const ev = [
      mkEvidence({ claim: 'The weather today is sunny and warm', confidence: 0.90 }),
      mkEvidence({ claim: 'Cooking recipe for pasta with tomato', confidence: 0.88 }),
    ];
    expect(detectSignalFromEvidence(ev, 'trend_analysis', 'q')).toBeNull();
  });
});
