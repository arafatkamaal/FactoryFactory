import { execFileSync } from "node:child_process";
import type { AgentHarness } from "../harness/adapter.js";
import type { CompiledFactory, RunRecord } from "../spec/schema.js";

export interface ReviewCycleStep {
  cycle: number;
  approved: boolean;
  summary: string;
}

export interface PrReviewCycleResult {
  approved: boolean;
  cycles: number;
  merged: boolean;
  steps: ReviewCycleStep[];
  lastComments?: string;
}

function getWorktreeDiff(worktreePath: string, baseBranch: string): string {
  try {
    return execFileSync("git", ["diff", `${baseBranch}...HEAD`], {
      cwd: worktreePath,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).slice(0, 12_000);
  } catch {
    return "";
  }
}

function parseReviewApproval(output: string): boolean {
  const upper = output.toUpperCase();
  return !(upper.includes("CHANGES_REQUESTED") || upper.includes("REJECTED"));
}

function tryMergePr(worktreePath: string, prUrl?: string): boolean {
  if (!prUrl) return false;
  try {
    execFileSync("gh", ["pr", "merge", prUrl, "--squash", "--auto"], {
      cwd: worktreePath,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs an automated PR review -> fix -> re-verify -> re-push loop until
 * the reviewer approves (and optionally auto-merges) or `maxReviewCycles` is reached.
 */
export async function runPrReviewCycle(
  compiled: CompiledFactory,
  record: RunRecord,
  harness: AgentHarness,
  reverifyAndPush: () => { passed: boolean; output: string },
): Promise<PrReviewCycleResult> {
  const maxCycles = compiled.spec.guardrails.maxReviewCycles;
  const baseBranch = compiled.spec.target.baseBranch || compiled.repoProfile.baseBranch;
  const steps: ReviewCycleStep[] = [];
  let cycles = 0;

  while (true) {
    const diff = getWorktreeDiff(record.worktreePath, baseBranch);
    const reviewRes = await harness.runPhase({
      phase: "SPEC",
      prompt: [
        "# Automated PR Reviewer",
        "Review the diff against the ticket requirements. Reply with APPROVED if clean, or CHANGES_REQUESTED with specific fixes needed.",
        diff ? `## Diff\n\`\`\`diff\n${diff}\n\`\`\`` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      worktreePath: record.worktreePath,
      ticketId: record.ticketId,
      ticketTitle: record.ticketTitle,
      ticketBody: record.ticketBody,
    });

    const approved = reviewRes.success && parseReviewApproval(reviewRes.output);
    steps.push({ cycle: cycles + 1, approved, summary: reviewRes.output });

    if (approved) {
      const shouldMerge =
        compiled.spec.guardrails.autonomy === "auto-merge" ||
        compiled.spec.guardrails.autonomy === "dark";
      const merged = shouldMerge ? tryMergePr(record.worktreePath, record.prUrl) : false;
      return { approved: true, cycles, merged, steps };
    }

    if (cycles >= maxCycles) {
      return {
        approved: false,
        cycles,
        merged: false,
        steps,
        lastComments: reviewRes.output,
      };
    }

    cycles += 1;
    const fixRes = await harness.runPhase({
      phase: "REPAIR",
      prompt: "# PR Review Fixer\nAddress all review comments cleanly and commit your fixes.",
      worktreePath: record.worktreePath,
      ticketId: record.ticketId,
      ticketTitle: record.ticketTitle,
      ticketBody: record.ticketBody,
      lastError: reviewRes.output,
    });

    if (!fixRes.success) {
      return {
        approved: false,
        cycles,
        merged: false,
        steps,
        lastComments: fixRes.output,
      };
    }

    const verify = reverifyAndPush();
    if (!verify.passed) {
      return {
        approved: false,
        cycles,
        merged: false,
        steps,
        lastComments: verify.output,
      };
    }
  }
}
