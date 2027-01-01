import { execFileSync, execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createHarness, type AgentHarness } from "../harness/adapter.js";
import { createGitHubPr } from "../pr/github-pr.js";
import { runPrReviewCycle } from "../pr/review-cycle.js";
import { runInDockerSandbox } from "../sandbox/docker.js";
import type { CompiledFactory, FsmState, RunRecord } from "../spec/schema.js";
import { runHoldoutEvaluation } from "../verify/holdout.js";
import { WorktreeManager } from "../worktree/manager.js";
import { StateStore } from "./state-store.js";

export interface TicketInput {
  id: string;
  title: string;
  body?: string;
  createPr?: boolean;
}

export interface VerifyResult {
  passed: boolean;
  output: string;
}

function readPrompt(promptsDir: string, name: string): string {
  const p = path.join(promptsDir, `${name}.md`);
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}

function runVerificationCommands(
  worktreePath: string,
  commands: CompiledFactory["resolvedCommands"],
  sandbox: CompiledFactory["spec"]["sandbox"],
): VerifyResult {
  const steps = [
    ["typecheck", commands.typecheck],
    ["lint", commands.lint],
    ["test", commands.test],
    ["build", commands.build],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));

  if (steps.length === 0) {
    return { passed: true, output: "No verification commands configured; skipped." };
  }

  const logs: string[] = [];
  for (const [label, cmd] of steps) {
    try {
      const out =
        sandbox.mode === "docker"
          ? runInDockerSandbox({
              image: sandbox.image,
              network: sandbox.network,
              worktreePath,
              command: cmd,
            })
          : execSync(cmd, { cwd: worktreePath, encoding: "utf8", stdio: "pipe" });
      logs.push(`[${label}] PASS: ${cmd}\n${out.trim()}`);
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; message: string };
      const detail = [e.stdout, e.stderr, e.message].filter(Boolean).join("\n").trim();
      logs.push(`[${label}] FAIL: ${cmd}\n${detail}`);
      return { passed: false, output: logs.join("\n\n") };
    }
  }

  return { passed: true, output: logs.join("\n\n") };
}

function pushBranchIfOriginExists(worktreePath: string, branch: string): boolean {
  try {
    execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: worktreePath,
      stdio: "ignore",
    });
  } catch {
    return false;
  }

  execFileSync("git", ["push", "-u", "origin", branch], {
    cwd: worktreePath,
    stdio: "pipe",
  });
  return true;
}

/**
 * Executes a ticket through the compiled factory's durable FSM.
 */
export async function runTicket(
  compiled: CompiledFactory,
  ticket: TicketInput,
  harnessOverride?: AgentHarness,
): Promise<RunRecord> {
  const repoPath = compiled.repoProfile.repoPath;
  const store = new StateStore(repoPath);
  const worktrees = new WorktreeManager(
    repoPath,
    compiled.spec.target.worktreeDir,
    compiled.spec.target.baseBranch || compiled.repoProfile.baseBranch,
  );
  const harness = harnessOverride ?? createHarness(compiled.spec.harness.provider);

  const handle = worktrees.ensureWorktree(ticket.id);
  const now = new Date().toISOString();
  const record: RunRecord = {
    runId: `${ticket.id}-${randomUUID().slice(0, 8)}`,
    ticketId: ticket.id,
    ticketTitle: ticket.title,
    ticketBody: ticket.body ?? "",
    macro: compiled.spec.macro,
    state: "INTAKE",
    worktreePath: handle.worktreePath,
    branch: handle.branch,
    repairAttempts: 0,
    createdAt: now,
    updatedAt: now,
    history: [],
  };

  const startMs = Date.now();
  const maxMs = compiled.spec.guardrails.maxMinutesPerTicket * 60_000;

  const transition = (next: FsmState, status: "ok" | "fail", summary: string) => {
    record.elapsedMs = Date.now() - startMs;
    record.history.push({ state: record.state, timestamp: new Date().toISOString(), status, summary });
    record.state = next;
    store.save(record);
  };

  store.save(record);
  transition("SPEC", "ok", `Worktree ready at ${handle.branch}`);

  const specRes = await harness.runPhase({
    phase: "SPEC",
    prompt: readPrompt(compiled.promptsDir, "spec"),
    worktreePath: handle.worktreePath,
    ticketId: ticket.id,
    ticketTitle: ticket.title,
    ticketBody: record.ticketBody,
  });
  if (!specRes.success) {
    record.error = specRes.output;
    transition("ESCALATED", "fail", "Spec compilation failed");
    return record;
  }
  transition("IMPLEMENT", "ok", specRes.output);

  let lastError: string | undefined;
  const maxRepairs = compiled.spec.guardrails.maxRepairAttempts;

  while (true) {
    if (Date.now() - startMs > maxMs) {
      record.error = `Exceeded maxMinutesPerTicket (${compiled.spec.guardrails.maxMinutesPerTicket}m)`;
      transition("ESCALATED", "fail", record.error);
      return record;
    }

    const phase = record.repairAttempts === 0 ? "IMPLEMENT" : "REPAIR";
    const promptName = record.repairAttempts === 0 ? "implement" : "repair";
    const implRes = await harness.runPhase({
      phase,
      prompt: readPrompt(compiled.promptsDir, promptName),
      worktreePath: handle.worktreePath,
      ticketId: ticket.id,
      ticketTitle: ticket.title,
      ticketBody: record.ticketBody,
      lastError,
    });

    if (!implRes.success) {
      record.error = implRes.output;
      transition("ESCALATED", "fail", `${phase} phase failed`);
      return record;
    }

    transition("VERIFY", "ok", implRes.output);
    const verify = runVerificationCommands(
      handle.worktreePath,
      compiled.resolvedCommands,
      compiled.spec.sandbox,
    );

    if (verify.passed) {
      const holdout = await runHoldoutEvaluation(
        compiled.spec.verification.holdoutDir,
        handle.worktreePath,
        ticket.id,
        ticket.title,
        compiled.spec.verification.llmJudge,
        harness,
      );
      record.holdoutPassed = holdout.passed;

      if (!holdout.passed) {
        lastError = holdout.output;
        if (record.repairAttempts >= maxRepairs) {
          record.error = holdout.output;
          transition("ESCALATED", "fail", `Holdout evaluation failed after ${maxRepairs} repair attempts`);
          return record;
        }
        record.repairAttempts += 1;
        transition("IMPLEMENT", "fail", `Holdout failed; starting repair attempt ${record.repairAttempts}`);
        continue;
      }

      if (compiled.spec.guardrails.autoPush) {
        record.pushed = pushBranchIfOriginExists(handle.worktreePath, handle.branch);
      }

      const nextState: FsmState = compiled.states.includes("PR") ? "PR" : "DONE";
      transition(nextState, "ok", "All verification & holdout checks passed");
      if (nextState === "PR") {
        if (ticket.createPr) {
          record.prUrl = createGitHubPr(
            handle.worktreePath,
            compiled.spec.target.baseBranch || compiled.repoProfile.baseBranch,
            record,
            `${verify.output}\n\n${holdout.output}`,
          );
        }
        if (compiled.spec.guardrails.autoReview) {
          const reviewCycle = await runPrReviewCycle(compiled, record, harness, () => {
            const reVerify = runVerificationCommands(
              handle.worktreePath,
              compiled.resolvedCommands,
              compiled.spec.sandbox,
            );
            if (reVerify.passed && compiled.spec.guardrails.autoPush) {
              record.pushed = pushBranchIfOriginExists(handle.worktreePath, handle.branch);
            }
            return reVerify;
          });
          record.reviewCycles = reviewCycle.cycles;
          record.reviewApproved = reviewCycle.approved;
          record.merged = reviewCycle.merged;

          if (!reviewCycle.approved) {
            record.error = reviewCycle.lastComments ?? "PR review did not approve within maxReviewCycles";
            transition("ESCALATED", "fail", `PR review escalated after ${reviewCycle.cycles} cycle(s)`);
            return record;
          }
        }
        const doneMsg = record.merged
          ? `PR approved & merged: ${record.prUrl ?? handle.branch}`
          : record.prUrl
            ? `PR opened & approved: ${record.prUrl}`
            : record.pushed
              ? `Pushed & approved branch ${handle.branch}`
              : `Ready for PR on branch ${handle.branch}`;
        transition("DONE", "ok", doneMsg);
      }
      return record;
    }

    lastError = verify.output;
    if (record.repairAttempts >= maxRepairs) {
      record.error = verify.output;
      transition("ESCALATED", "fail", `Verification failed after ${maxRepairs} repair attempts`);
      return record;
    }

    record.repairAttempts += 1;
    transition("IMPLEMENT", "fail", `Verification failed; starting repair attempt ${record.repairAttempts}`);
  }
}
