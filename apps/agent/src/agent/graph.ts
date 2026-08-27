import { StateGraph, START, END } from '@langchain/langgraph';
import { AgentStateAnnotation, type AgentState } from './state.js';
import { routerNode } from './nodes/router.js';
import { retrievalNode } from './nodes/retrieval.js';
import { analystNode } from './nodes/analyst.js';
import { createPersistNode } from './nodes/persist.js';
import type { NodeDatabase } from '@research-agent/db';

/**
 * Conditional routing function based on user query intent:
 * - 'trend_analysis' | 'general_research' -> Route to 'retrieval'
 * - 'unknown' -> Skip retrieval and route directly to 'analyst' (for scope clarification)
 */
export function routeAfterRouter(state: AgentState): 'retrieval' | 'analyst' {
  if (state.intent === 'unknown') {
    return 'analyst';
  }
  return 'retrieval';
}

/**
 * Build the Research Intelligence LangGraph Multi-Agent Workflow:
 *
 *     [START]
 *        │
 *        ▼
 *    [Router]
 *        │ (addConditionalEdges based on intent)
 *        ├─────────────────────────────────┐
 *        │ ('trend_analysis' / 'general')  │ ('unknown')
 *        ▼                                 ▼
 *   [Retrieval]                     [Analyst]
 *        │                                 │
 *        ▼                                 ▼
 *    [Analyst]                           [END]
 *        │
 *        ▼
 *      [END]
 */
export function createResearchAgentGraph(opts: { db?: NodeDatabase | null } = {}) {
  const persistNode = createPersistNode(opts.db ?? null);
  const workflow = new StateGraph(AgentStateAnnotation)
    // 1. Register Nodes
    .addNode('router', routerNode)
    .addNode('retrieval', retrievalNode)
    .addNode('analyst', analystNode)
    .addNode('persist', persistNode)

    // 2. Define Entry Point
    .addEdge(START, 'router')

    // 3. Conditional Branching from Router
    .addConditionalEdges('router', routeAfterRouter, {
      retrieval: 'retrieval',
      analyst: 'analyst',
    })

    // 4. Sequential Flow from Retrieval to Analyst -> Persist
    .addEdge('retrieval', 'analyst')
    .addEdge('analyst', 'persist')

    // 5. Exit Point
    .addEdge('persist', END);

  return workflow.compile();
}

export const researchAgentGraph = createResearchAgentGraph();
