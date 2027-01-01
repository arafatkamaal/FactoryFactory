import { compileFactory } from "../compiler/expander.js";
import type { AgentHarness } from "../harness/adapter.js";
import { runTicket } from "../runtime/orchestrator.js";
import type { FactorySpec, RunRecord } from "../spec/schema.js";

export interface BenchmarkTicket {
  id: string;
  title: string;
  body?: string;
}

export interface FactoryEvalResult {
  specName: string;
  macro: FactorySpec["macro"];
  maxRepairAttempts: number;
  totalTickets: number;
  passedTickets: number;
  passRate: number;
  avgRepairs: number;
  avgElapsedMs: number;
  score: number;
  runs: RunRecord[];
}

/**
 * Benchmarks a FactorySpec against a suite of replay/synthetic tickets.
 */
export async function evaluateFactory(
  spec: FactorySpec,
  repoPath: string,
  tickets: BenchmarkTicket[],
  harnessOverride?: AgentHarness,
): Promise<FactoryEvalResult> {
  const compiled = compileFactory(spec, repoPath);
  const runs: RunRecord[] = [];

  for (const ticket of tickets) {
    const record = await runTicket(
      compiled,
      { id: ticket.id, title: ticket.title, body: ticket.body },
      harnessOverride,
    );
    runs.push(record);
  }

  const totalTickets = runs.length;
  const passedTickets = runs.filter((r) => r.state === "DONE").length;
  const passRate = totalTickets === 0 ? 0 : passedTickets / totalTickets;
  const avgRepairs =
    totalTickets === 0 ? 0 : runs.reduce((acc, r) => acc + r.repairAttempts, 0) / totalTickets;
  const avgElapsedMs =
    totalTickets === 0 ? 0 : runs.reduce((acc, r) => acc + (r.elapsedMs ?? 0), 0) / totalTickets;

  const score = Number((passRate * 100 - avgRepairs * 5).toFixed(2));

  return {
    specName: spec.name,
    macro: spec.macro,
    maxRepairAttempts: spec.guardrails.maxRepairAttempts,
    totalTickets,
    passedTickets,
    passRate,
    avgRepairs,
    avgElapsedMs,
    score,
    runs,
  };
}
