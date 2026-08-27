import { randomUUID } from 'node:crypto';
import type { EvidenceItem, SignalData, AgentIntent } from '../state.js';

export type SignalSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface SignalRule {
  id: string;
  name: string;
  category: string;
  keywords: string[];
  baseSeverity: SignalSeverity;
  ruleBonus: number;
}

export const SIGNAL_RULES: SignalRule[] = [
  {
    id: 'rule-investment-trend',
    name: 'Dòng vốn & Đầu tư Tăng trưởng',
    category: 'Venture Capital & Investment Trend',
    keywords: [
      'investment',
      'funding',
      'venture',
      'capital',
      'surged',
      'bùng nổ',
      'tỷ usd',
      'triệu usd',
      'billion',
      'million',
      'yoy',
      '$',
      'growth',
    ],
    baseSeverity: 'high',
    ruleBonus: 0.05,
  },
  {
    id: 'rule-tech-breakthrough',
    name: 'Đột phá Công nghệ & Độ trễ',
    category: 'Technological Breakthrough',
    keywords: ['breakthrough', 'breakthroughs', 'latency', 'sub-300ms', 'sub-250ms', 'đột phá', 'milestone', 'architectures'],
    baseSeverity: 'medium',
    ruleBonus: 0.03,
  },
  {
    id: 'rule-market-shift',
    name: 'Chuyển dịch Mô hình & Nghiên cứu Doanh nghiệp',
    category: 'Market Shift & Enterprise Research',
    keywords: ['enterprise adoption', 'market shift', 'paradigm', 'chuyển dịch', 'thị phần', 'global 2000', 'retire', 'standard', 'production deployment', 'lead analyst', 'research push'],
    baseSeverity: 'high',
    ruleBonus: 0.04,
  },
];

/**
 * Calculates dynamic severity based on normalized confidence score.
 * Formula:
 * - Score >= 0.85 -> CRITICAL
 * - 0.75 <= Score < 0.85 -> HIGH
 * - 0.65 <= Score < 0.75 -> MEDIUM
 * - Score < 0.65 -> LOW
 */
export function calculateSeverity(score: number): SignalSeverity {
  if (score >= 0.85) return 'critical';
  if (score >= 0.75) return 'high';
  if (score >= 0.65) return 'medium';
  return 'low';
}

/**
 * Extracts a concise subject topic from evidence claim or source title.
 */
function extractEvidenceSubject(claim: string, sourceTitle: string): string {
  // If sourceTitle is a clean descriptive article title (like VentureBeat news), use it
  if (sourceTitle && !sourceTitle.includes('.txt') && !sourceTitle.includes('.md')) {
    return sourceTitle.trim();
  }

  // Otherwise, extract the core subject phrase from the first 80 characters of the claim
  const firstPhrase = claim.split(/[:,–—\n]/)[0]?.trim() || claim.substring(0, 70);
  return firstPhrase.length > 80 ? `${firstPhrase.substring(0, 77)}...` : firstPhrase;
}

/**
 * Detects a meaningful technology/market signal strictly grounded in real evidence items.
 * Guaranteed 100% RAG Faithfulness: Zero echoing of user query claims into signal output.
 *
 * Scoring Formula:
 * Final Score = min(0.99, round(0.6 * TopScore + 0.4 * AvgScore + RuleBonus, 3))
 */
export function detectSignalFromEvidence(
  evidence: EvidenceItem[],
  intent: AgentIntent | null,
  _query: string
): SignalData | null {
  // 1. Condition: Only evaluate for trend_analysis intent
  if (intent !== 'trend_analysis') {
    return null;
  }

  // 2. Condition: Minimum evidence requirements (at least 2 evidence items)
  if (!evidence || evidence.length < 2) {
    console.log(`ℹ️ [Signal Rules] Insufficient evidence count (${evidence.length}/2). Skipping signal generation.`);
    return null;
  }

  // 3. Condition: Strict confidence threshold
  const topScore = Math.max(...evidence.map((e) => e.confidence));
  const avgScore = evidence.reduce((sum, e) => sum + e.confidence, 0) / evidence.length;

  if (topScore < 0.70 || avgScore < 0.65) {
    console.log(`ℹ️ [Signal Rules] Near-miss / Below threshold (Top: ${topScore.toFixed(3)} < 0.70 or Avg: ${avgScore.toFixed(3)} < 0.65). Signal suppressed.`);
    return null;
  }

  const primaryClaimLower = evidence[0].claim.toLowerCase();
  const secondaryClaimLower = (evidence[1]?.claim || '').toLowerCase();

  // 4. Primary-Weighted Rule Matching: 70% weight to primaryEvidence, 30% to secondaryEvidence
  let matchedRule: SignalRule | null = null;
  let maxScore = 0;

  for (const rule of SIGNAL_RULES) {
    const primaryMatches = rule.keywords.filter((kw) => primaryClaimLower.includes(kw)).length;
    const secondaryMatches = rule.keywords.filter((kw) => secondaryClaimLower.includes(kw)).length;
    
    const ruleMatchScore = primaryMatches * 3 + secondaryMatches * 1;
    if (ruleMatchScore >= 1 && ruleMatchScore > maxScore) {
      maxScore = ruleMatchScore;
      matchedRule = rule;
    }
  }

  if (!matchedRule) {
    console.log(`ℹ️ [Signal Rules] Evidence claims do not trigger any market shift or investment rule.`);
    return null;
  }

  // 5. Calculate final weighted score and dynamic severity
  const weightedScore = 0.6 * topScore + 0.4 * avgScore + matchedRule.ruleBonus;
  const finalScore = Math.min(0.99, Number(weightedScore.toFixed(3)));
  const severity = calculateSeverity(finalScore);

  // 6. Synthesize dynamic Signal Title & Summary STRICTLY from real evidence (Zero user query injection)
  const primaryEvidence = evidence[0];
  const secondaryEvidence = evidence[1];

  // Extract financial numbers or metrics ONLY from the evidence claim text
  const metricMatch = primaryEvidence.claim.match(/(\$[\d.]+\s*(billion|million|B|M)|[\d.]+\s*(tỷ|triệu)\s*USD|\d+%\s*YoY|sub-\d+ms)/i);
  const metricStr = metricMatch ? ` [${metricMatch[0]}]` : '';

  const evidenceSubject = extractEvidenceSubject(primaryEvidence.claim, primaryEvidence.sourceTitle);
  const dynamicTitle = `Tín hiệu [${matchedRule.name}]: ${evidenceSubject}${metricStr}`;
  const dynamicSummary = `${primaryEvidence.claim}. ${secondaryEvidence?.claim || ''}`.trim();

  return {
    id: randomUUID(),
    title: dynamicTitle,
    summary: dynamicSummary,
    severity,
    score: finalScore,
    category: matchedRule.category,
    detectedAt: new Date().toISOString(),
  };
}
