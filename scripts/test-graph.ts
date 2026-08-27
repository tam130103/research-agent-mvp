import 'dotenv/config';
import { researchAgentGraph } from '../apps/agent/src/agent/graph.js';
import type { AgentState } from '../apps/agent/src/agent/state.js';

const EDGE_CASE_SCENARIOS = [
  {
    id: 1,
    name: 'Edge Case 1: Mixed Personnel + Financial Investment Query',
    query: "Rob Strechay's appointment signals VentureBeat's $10M investment in AI research",
    expectedIntent: 'trend_analysis',
    expectedSignal: true,
  },
  {
    id: 2,
    name: 'Edge Case 2: Near-Miss Query (Trend Intent with Low Relevance Data)',
    query: 'Quantum computing qubit market valuation forecast 2035',
    expectedIntent: 'trend_analysis',
    expectedSignal: false, // Suppressed by confidence threshold
  },
];

async function runScenario(scenario: (typeof EDGE_CASE_SCENARIOS)[0]) {
  console.log('\n======================================================================');
  console.log(`🧪 RUNNING [${scenario.name}]`);
  console.log('======================================================================');
  console.log(`📥 Input Query: "${scenario.query}"`);
  console.log(`🎯 Expected: Intent="${scenario.expectedIntent}", Signal=${scenario.expectedSignal ? 'YES' : 'NO (Suppressed)'}\n`);

  const startTime = Date.now();

  console.log('🔄 Executing LangGraph Stream Steps:');
  console.log('----------------------------------------------------------------------');

  const stream = await researchAgentGraph.stream(
    {
      userId: 'usr-test-edge',
      query: scenario.query,
    },
    { streamMode: 'updates' }
  );

  let stepNumber = 1;
  const accumulatedState: Record<string, any> = {
    userId: 'usr-test-edge',
    query: scenario.query,
    intent: null,
    rewrittenQuery: null,
    retrievedChunks: [],
    evidence: [],
    signal: null,
    report: null,
    alert: null,
    events: [],
  };

  for await (const update of stream) {
    const nodeName = Object.keys(update)[0];
    const nodeOutput = update[nodeName];
    console.log(`   👉 Step ${stepNumber++}: [Node: "${nodeName}"] completed.`);

    if (nodeName === 'router') {
      accumulatedState.intent = nodeOutput.intent;
      accumulatedState.rewrittenQuery = nodeOutput.rewrittenQuery;
      console.log(`      - Classified Intent : "${nodeOutput.intent}" [${nodeOutput.intent === scenario.expectedIntent ? '✅ MATCH' : '❌ MISMATCH'}]`);
      console.log(`      - Rewritten Query   : "${nodeOutput.rewrittenQuery}"`);
    } else if (nodeName === 'retrieval') {
      accumulatedState.retrievedChunks = nodeOutput.retrievedChunks || [];
      accumulatedState.evidence = nodeOutput.evidence || [];
      console.log(`      - Chunks Retrieved  : ${nodeOutput.retrievedChunks?.length || 0} chunks`);
      console.log(`      - Top Dify Score    : ${nodeOutput.retrievedChunks?.[0]?.score ?? 'N/A'}`);
      console.log(`      - Evidence Count    : ${nodeOutput.evidence?.length || 0} items`);
    } else if (nodeName === 'analyst') {
      accumulatedState.signal = nodeOutput.signal;
      accumulatedState.report = nodeOutput.report;
      accumulatedState.alert = nodeOutput.alert;
      console.log(`      - Signal Detected   : ${nodeOutput.signal ? `"${nodeOutput.signal.title}" (${nodeOutput.signal.severity.toUpperCase()}, score: ${nodeOutput.signal.score})` : 'None'}`);
      console.log(`      - Report Generated  : "${nodeOutput.report?.title}"`);
      console.log(`      - Alert Dispatched  : ${nodeOutput.alert ? `"${nodeOutput.alert.title}"` : 'None'}`);
    }

    if (nodeOutput.events) {
      accumulatedState.events = accumulatedState.events.concat(nodeOutput.events);
    }
  }

  const durationMs = Date.now() - startTime;
  console.log('----------------------------------------------------------------------');
  console.log(`⏱️ Total Execution Latency: ${durationMs}ms`);

  // Final State Inspection
  console.log('\n📋 Final Agent State Summary:');
  console.log(`- Intent            : ${accumulatedState.intent} [${accumulatedState.intent === scenario.expectedIntent ? '✅ MATCH' : '❌ MISMATCH'}]`);
  console.log(`- Chunks Count      : ${accumulatedState.retrievedChunks.length}`);
  console.log(`- Evidence Count    : ${accumulatedState.evidence.length}`);
  console.log(`- Has Signal        : ${accumulatedState.signal ? '✅ YES' : '❌ NO'} [${(!!accumulatedState.signal) === scenario.expectedSignal ? '✅ CORRECT' : '❌ INCORRECT'}]`);
  if (accumulatedState.signal) {
    console.log(`  ├─ Title          : ${accumulatedState.signal.title}`);
    console.log(`  ├─ Category       : ${accumulatedState.signal.category}`);
    console.log(`  ├─ Severity       : ${accumulatedState.signal.severity.toUpperCase()} (Calculated Score: ${accumulatedState.signal.score})`);
    console.log(`  └─ Summary        : ${accumulatedState.signal.summary.substring(0, 160)}...`);
  }
  console.log(`- Has Alert         : ${accumulatedState.alert ? '✅ YES' : '❌ NO'}`);
  console.log(`- Report Title      : ${accumulatedState.report?.title}`);

  if (accumulatedState.retrievedChunks.length > 0) {
    console.log('\n📄 Top Retrieved Dify Chunks:');
    accumulatedState.retrievedChunks.slice(0, 3).forEach((c: any, idx: number) => {
      console.log(`   #${idx + 1} [Score: ${c.score}] [Doc: ${c.title}]`);
      console.log(`      "${c.content.substring(0, 130)}..."`);
    });
  }

  if (accumulatedState.evidence.length > 0) {
    console.log('\n💡 Extracted Evidence (Dynamic Claims):');
    accumulatedState.evidence.forEach((e: any, idx: number) => {
      console.log(`   #${idx + 1} [Confidence: ${e.confidence}] "${e.claim}"`);
    });
  }

  console.log('\n📜 Events Timeline Stream:');
  accumulatedState.events.forEach((ev: any, i: number) => {
    console.log(`   ${i + 1}. [${ev.timestamp.split('T')[1]?.slice(0, 8)}] [Node: ${ev.node}] Event: "${ev.type}"`);
  });
}

async function main() {
  console.log('======================================================================');
  console.log('🧠 Research Intelligence Agent MVP - Edge Case Verification Test');
  console.log('======================================================================');

  const customQuery = process.argv[2];
  if (customQuery) {
    console.log(`\n🔍 Executing with Custom User Query: "${customQuery}"`);
    await runScenario({
      id: 0,
      name: 'Custom User Scenario',
      query: customQuery,
      expectedIntent: 'trend_analysis',
      expectedSignal: false,
    });
  } else {
    for (let i = 0; i < EDGE_CASE_SCENARIOS.length; i++) {
      await runScenario(EDGE_CASE_SCENARIOS[i]);
      if (i < EDGE_CASE_SCENARIOS.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  console.log('\n======================================================================');
  console.log('🎉 EDGE CASE TEST SCENARIOS COMPLETED!');
  console.log('======================================================================\n');
}

main().catch((err) => {
  console.error('❌ Fatal Graph Execution Error:', err);
  process.exit(1);
});
