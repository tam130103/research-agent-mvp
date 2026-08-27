import type { AgentState, AgentStateUpdate, AgentIntent, AgentEvent } from '../state.js';

export interface IntentScoringResult {
  intent: AgentIntent;
  trendScore: number;
  researchScore: number;
  matchedTrendKeywords: string[];
  matchedResearchKeywords: string[];
}

/**
 * Weighted scoring intent classifier.
 * Evaluates semantic weights instead of fragile if-else keyword trees.
 */
export function classifyQueryIntent(rawQuery: string): IntentScoringResult {
  const lowerQuery = rawQuery.toLowerCase();

  // 1. Off-topic check
  const offTopicKeywords = ['thời tiết', 'weather', 'chơi game', 'món ăn', 'công thức nấu', 'hôm nay ăn gì'];
  if (offTopicKeywords.some((kw) => lowerQuery.includes(kw))) {
    return {
      intent: 'unknown',
      trendScore: 0,
      researchScore: 0,
      matchedTrendKeywords: [],
      matchedResearchKeywords: [],
    };
  }

  // 2. Trend & Investment Weighted Vocabulary
  const trendWeightedRules = [
    { weight: 4, keywords: ['$', 'billion', 'million', 'tỷ usd', 'triệu usd', 'valuation', 'funding round', 'vốn đầu tư', 'capital flow'] },
    { weight: 3, keywords: ['investment', 'đầu tư', 'funding', 'market size', 'market forecast', 'dự báo thị trường', 'venture capital', 'tăng trưởng nóng', 'growth rate', 'yoy'] },
    { weight: 2, keywords: ['trend', 'xu hướng', 'surge', 'boom', 'market shift', 'market trends'] },
  ];

  // 3. Technical & Personnel Research Weighted Vocabulary
  const researchWeightedRules = [
    { weight: 4, keywords: ['appointed', 'joins', 'hired', 'lead analyst', 'who is', 'tiểu sử', 'interview', 'profile'] },
    { weight: 3, keywords: ['latency', 'benchmark', 'architecture', 'kiến trúc', 'how to', 'tutorial', 'specifications', 'stategraph', 'redesign'] },
    { weight: 2, keywords: ['là gì', 'what is', 'deep dive', 'overview', 'tổng quan', 'framework', 'mechanics'] },
  ];

  let trendScore = 0;
  const matchedTrendKeywords: string[] = [];
  for (const group of trendWeightedRules) {
    for (const kw of group.keywords) {
      if (lowerQuery.includes(kw)) {
        trendScore += group.weight;
        matchedTrendKeywords.push(kw);
      }
    }
  }

  let researchScore = 0;
  const matchedResearchKeywords: string[] = [];
  for (const group of researchWeightedRules) {
    for (const kw of group.keywords) {
      if (lowerQuery.includes(kw)) {
        researchScore += group.weight;
        matchedResearchKeywords.push(kw);
      }
    }
  }

  let intent: AgentIntent = 'general_research';

  if (trendScore === 0 && researchScore === 0) {
    if (rawQuery.length < 4) {
      intent = 'unknown';
    } else {
      intent = 'general_research';
    }
  } else if (trendScore > researchScore) {
    intent = 'trend_analysis';
  } else {
    intent = 'general_research';
  }

  return {
    intent,
    trendScore,
    researchScore,
    matchedTrendKeywords,
    matchedResearchKeywords,
  };
}

/**
 * Router Node:
 * 1. Analyzes user query using weighted scoring classification.
 * 2. Rewrites query for optimized semantic retrieval.
 * 3. Emits 'router.completed' event.
 */
export async function routerNode(state: AgentState): Promise<AgentStateUpdate> {
  const rawQuery = (state.query || '').trim();
  const scoring = classifyQueryIntent(rawQuery);

  let rewrittenQuery = rawQuery;
  if (scoring.intent === 'trend_analysis') {
    rewrittenQuery = `${rawQuery} technology market trends industry adoption venture capital funding metrics`;
  } else if (scoring.intent === 'general_research') {
    rewrittenQuery = `${rawQuery} deep architectural analysis core mechanics technical specifications`;
  }

  const timestamp = new Date().toISOString();
  const event: AgentEvent = {
    type: 'router.completed',
    timestamp,
    node: 'router',
    data: {
      originalQuery: rawQuery,
      intent: scoring.intent,
      trendScore: scoring.trendScore,
      researchScore: scoring.researchScore,
      matchedTrendKeywords: scoring.matchedTrendKeywords,
      matchedResearchKeywords: scoring.matchedResearchKeywords,
      rewrittenQuery,
    },
  };

  return {
    intent: scoring.intent,
    rewrittenQuery,
    events: [event],
  };
}
