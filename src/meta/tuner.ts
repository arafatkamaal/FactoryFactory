import type { AgentHarness } from "../harness/adapter.js";
import type { FactorySpec } from "../spec/schema.js";
import { evaluateFactory, type BenchmarkTicket, type FactoryEvalResult } from "./evaluator.js";

export interface TuneResult {
  bestSpec: FactorySpec;
  bestEval: FactoryEvalResult;
  allResults: FactoryEvalResult[];
}

/**
 * Evaluates candidate FactorySpec mutations against benchmark tickets and
 * selects the highest-scoring configuration (Meta-Evolution loop).
 */
export async function tuneFactory(
  baseSpec: FactorySpec,
  repoPath: string,
  tickets: BenchmarkTicket[],
  candidates?: FactorySpec[],
  harnessOverride?: AgentHarness,
): Promise<TuneResult> {
  const pool: FactorySpec[] = candidates ?? [
    baseSpec,
    {
      ...baseSpec,
      guardrails: { ...baseSpec.guardrails, maxRepairAttempts: Math.min(5, baseSpec.guardrails.maxRepairAttempts + 2) },
    },
    {
      ...baseSpec,
      macro: baseSpec.macro === "bugfix" ? "feature" : "bugfix",
    },
  ];

  const evaluated: Array<{ spec: FactorySpec; result: FactoryEvalResult }> = [];
  for (let i = 0; i < pool.length; i += 1) {
    const candidate = pool[i];
    const scopedTickets = tickets.map((t) => ({ ...t, id: `eval-${i}-${t.id}` }));
    const result = await evaluateFactory(candidate, repoPath, scopedTickets, harnessOverride);
    evaluated.push({ spec: candidate, result });
  }

  evaluated.sort((a, b) => b.result.score - a.result.score);

  return {
    bestSpec: evaluated[0].spec,
    bestEval: evaluated[0].result,
    allResults: evaluated.map((e) => e.result),
  };
}
