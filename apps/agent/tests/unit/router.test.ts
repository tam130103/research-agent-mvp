import { describe, it, expect } from 'vitest';
import { classifyQueryIntent } from '../../src/agent/nodes/router.js';

describe('classifyQueryIntent (Day 6-8 regression)', () => {
  it('classifies off-topic to unknown', () => {
    expect(classifyQueryIntent('thời tiết hôm nay thế nào').intent).toBe('unknown');
    expect(classifyQueryIntent('weather forecast tomorrow').intent).toBe('unknown');
    expect(classifyQueryIntent('hôm nay ăn gì').intent).toBe('unknown');
    expect(classifyQueryIntent('công thức nấu món ăn').intent).toBe('unknown');
  });

  it('classifies short query <4 chars to unknown', () => {
    expect(classifyQueryIntent('hi').intent).toBe('unknown');
    expect(classifyQueryIntent('a b').intent).toBe('unknown');
  });

  it('classifies trend_analysis when trendScore > researchScore', () => {
    const r = classifyQueryIntent('AI investment $2B billion funding surge market forecast');
    expect(r.intent).toBe('trend_analysis');
    expect(r.trendScore).toBeGreaterThan(r.researchScore);
    expect(r.matchedTrendKeywords.length).toBeGreaterThan(0);
  });

  it('classifies general_research for technical queries', () => {
    const r = classifyQueryIntent('how to implement StateGraph architecture with low latency benchmark');
    expect(r.intent).toBe('general_research');
    expect(r.researchScore).toBeGreaterThan(0);
  });

  it('defaults to general_research when no keywords matched but length >=4', () => {
    const r = classifyQueryIntent('quantum computing overview');
    // no trend/research keywords? actually 'overview' is research weight 2 -> should be general_research
    expect(r.intent).toBe('general_research');
    const r2 = classifyQueryIntent('tell me about philosophy');
    expect(r2.intent).toBe('general_research');
  });

  it('weighted scoring: $ / billion weight 4 beats latency weight 3', () => {
    const mixed = classifyQueryIntent('latency $10M investment');
    // trend: $ (4) + investment (3?) vs research: latency (3) -> trend 4 > research 3? Actually investment also trend 3, so trend wins
    expect(mixed.intent).toBe('trend_analysis');
  });

  it('Vietnamese trend keywords work', () => {
    const r = classifyQueryIntent('dự báo thị trường vốn đầu tư tỷ usd tăng trưởng nóng');
    expect(r.intent).toBe('trend_analysis');
    expect(r.matchedTrendKeywords).toContain('tỷ usd');
  });

  it('Vietnamese research keywords work', () => {
    const r = classifyQueryIntent('kiến trúc hệ thống là gì tổng quan framework');
    expect(r.intent).toBe('general_research');
    expect(r.matchedResearchKeywords.length).toBeGreaterThan(0);
  });

  it('case-insensitive matching', () => {
    const lower = classifyQueryIntent('investment');
    const upper = classifyQueryIntent('INVESTMENT');
    expect(lower.intent).toBe(upper.intent);
    expect(lower.trendScore).toBe(upper.trendScore);
  });

  it('tie-break: research wins when equal scores (>0)', () => {
    // Create equal scores: use one trend weight2 'trend' and one research weight2 'what is' -> both 2
    const r = classifyQueryIntent('trend what is');
    expect(r.trendScore).toBe(2);
    expect(r.researchScore).toBe(2);
    expect(r.intent).toBe('general_research');
  });
});
