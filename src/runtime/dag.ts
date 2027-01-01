import type { AgentHarness } from "../harness/adapter.js";
import type { CompiledFactory, RunRecord } from "../spec/schema.js";
import { runTicket } from "./orchestrator.js";

export interface DagTask {
  id: string;
  title: string;
  body?: string;
  dependsOn?: string[];
}

export interface DagSwarmResult {
  parentTicketId: string;
  waves: string[][];
  runs: Record<string, RunRecord>;
  allSucceeded: boolean;
}

/**
 * Computes topological execution waves for a DAG of subtasks.
 * Throws if a dependency cycle or unknown task ID is detected.
 */
export function buildExecutionWaves(tasks: DagTask[]): string[][] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (const task of tasks) {
    for (const dep of task.dependsOn ?? []) {
      if (!byId.has(dep)) {
        throw new Error(`Task "${task.id}" depends on unknown task "${dep}"`);
      }
    }
  }

  const remaining = new Set(tasks.map((t) => t.id));
  const completed = new Set<string>();
  const waves: string[][] = [];

  while (remaining.size > 0) {
    const wave: string[] = [];
    for (const id of remaining) {
      const deps = byId.get(id)?.dependsOn ?? [];
      if (deps.every((d) => completed.has(d))) {
        wave.push(id);
      }
    }
    if (wave.length === 0) {
      throw new Error(`Cycle detected in DAG tasks: ${[...remaining].join(", ")}`);
    }
    for (const id of wave) {
      remaining.delete(id);
      completed.add(id);
    }
    waves.push(wave);
  }

  return waves;
}

/**
 * Executes a DAG of subtasks concurrently in topological waves,
 * giving each subtask its own isolated git worktree.
 */
export async function runDagSwarm(
  compiled: CompiledFactory,
  parentTicketId: string,
  tasks: DagTask[],
  harnessOverride?: AgentHarness,
): Promise<DagSwarmResult> {
  const waves = buildExecutionWaves(tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const runs: Record<string, RunRecord> = {};
  let allSucceeded = true;

  for (const wave of waves) {
    const results = await Promise.all(
      wave.map(async (taskId) => {
        const task = byId.get(taskId)!;
        const record = await runTicket(
          compiled,
          {
            id: `${parentTicketId}-${task.id}`,
            title: task.title,
            body: task.body,
          },
          harnessOverride,
        );
        return { taskId, record };
      }),
    );

    for (const { taskId, record } of results) {
      runs[taskId] = record;
      if (record.state !== "DONE") {
        allSucceeded = false;
      }
    }

    if (!allSucceeded) {
      break;
    }
  }

  return { parentTicketId, waves, runs, allSucceeded };
}
