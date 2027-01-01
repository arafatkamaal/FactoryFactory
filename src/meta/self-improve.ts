import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { CompiledFactory, RunRecord } from "../spec/schema.js";
import { StateStore } from "../runtime/state-store.js";

export interface ImprovementFinding {
  runId: string;
  ticketId: string;
  category: "escalation" | "high-repairs" | "mock-harness" | "missing-verify";
  summary: string;
  recommendation: string;
}

export interface SelfImproveReport {
  runsAnalyzed: number;
  findings: ImprovementFinding[];
  lessonsFile: string;
}

/**
 * Inspects persisted factory runs and compiled configuration to identify
 * shortcomings, failures, and optimization opportunities, appending
 * structured lessons to `.factory/lessons.md`.
 */
export function analyzeRunsForGaps(repoPath: string): SelfImproveReport {
  const absRepo = path.resolve(repoPath);
  const store = new StateStore(absRepo);
  const runs: RunRecord[] = store.list();
  const compiledPath = path.join(absRepo, ".factory", "compiled.json");
  const compiled = existsSync(compiledPath)
    ? (JSON.parse(readFileSync(compiledPath, "utf8")) as CompiledFactory)
    : null;

  const findings: ImprovementFinding[] = [];

  if (compiled) {
    if (compiled.spec.harness.provider === "mock") {
      findings.push({
        runId: "config",
        ticketId: "CONFIG",
        category: "mock-harness",
        summary: "Factory is using the dry-run 'mock' harness instead of a real coding agent CLI.",
        recommendation: "Switch harness.provider in factory.yaml to an installed CLI (e.g. opencode, claude-code, codex, gemini-cli).",
      });
    }
    const cmds = compiled.resolvedCommands;
    if (!cmds.test && !cmds.lint && !cmds.typecheck && !cmds.build) {
      findings.push({
        runId: "config",
        ticketId: "CONFIG",
        category: "missing-verify",
        summary: "No verification commands (test/lint/typecheck/build) are configured.",
        recommendation: "Add verification.commands in factory.yaml so the factory can catch regressions.",
      });
    }
  }

  for (const run of runs) {
    if (run.state === "ESCALATED") {
      findings.push({
        runId: run.runId,
        ticketId: run.ticketId,
        category: "escalation",
        summary: `Run escalated after ${run.repairAttempts} repair(s): ${(run.error ?? "unknown error").split("\n")[0]}`,
        recommendation: "Inspect failure logs, tighten role prompts in .factory/prompts/, or increase maxRepairAttempts.",
      });
    } else if (run.repairAttempts >= 2) {
      findings.push({
        runId: run.runId,
        ticketId: run.ticketId,
        category: "high-repairs",
        summary: `Run required ${run.repairAttempts} repair iterations before passing.`,
        recommendation: "Enrich .factory/prompts/implement.md with repo-specific conventions to pass on first attempt.",
      });
    }
  }

  const lessonsFile = path.join(absRepo, ".factory", "lessons.md");
  mkdirSync(path.dirname(lessonsFile), { recursive: true });

  if (findings.length > 0) {
    const block = [
      `## Reflection (${new Date().toISOString()})`,
      ...findings.map(
        (f) => `- **[${f.category}]** (${f.ticketId} / \`${f.runId}\`): ${f.summary} -> *Fix:* ${f.recommendation}`,
      ),
      "",
    ].join("\n");
    appendFileSync(lessonsFile, block, "utf8");
  }

  return {
    runsAnalyzed: runs.length,
    findings,
    lessonsFile,
  };
}
