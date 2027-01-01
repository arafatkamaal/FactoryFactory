import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compileFactory, parseFactorySpec } from "../src/compiler/expander.js";
import type { AgentHarness, HarnessInput, HarnessResult } from "../src/harness/adapter.js";
import { runTicket } from "../src/runtime/orchestrator.js";

const tempDirs: string[] = [];

function makeGitRepo(prefix: string): string {
  const dir = path.join(tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  mkdirSync(dir, { recursive: true });
  tempDirs.push(dir);
  execSync("git init -b main", { cwd: dir, stdio: "ignore" });
  execSync('git config user.email "test@example.com"', { cwd: dir, stdio: "ignore" });
  execSync('git config user.name "Test User"', { cwd: dir, stdio: "ignore" });
  writeFileSync(path.join(dir, "README.md"), "# Test Repo\n");
  execSync("git add . && git commit -m 'init'", { cwd: dir, stdio: "ignore" });
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("PR Auto-Reviewer & Fixer Cycle", () => {
  it("loops review -> fix -> re-verify until approved", async () => {
    const repo = makeGitRepo("ff-review-pass");
    const spec = parseFactorySpec(`
version: "1"
name: review-cycle-factory
macro: bugfix
guardrails:
  autoReview: true
  maxReviewCycles: 3
verification:
  autoDetect: false
`);
    const compiled = compileFactory(spec, repo);
    let reviewCalls = 0;

    const harness: AgentHarness = {
      provider: "mock",
      async runPhase(input: HarnessInput): Promise<HarnessResult> {
        if (input.prompt.includes("Automated PR Reviewer")) {
          reviewCalls += 1;
          if (reviewCalls === 1) {
            return { success: true, output: "CHANGES_REQUESTED: Missing edge-case guard" };
          }
          return { success: true, output: "APPROVED: Looks clean" };
        }
        return { success: true, output: `ok:${input.phase}` };
      },
    };

    const record = await runTicket(compiled, { id: "PR-1", title: "Add guard" }, harness);
    expect(record.state).toBe("DONE");
    expect(record.reviewApproved).toBe(true);
    expect(record.reviewCycles).toBe(1);
  });

  it("escalates when PR review keeps rejecting past maxReviewCycles", async () => {
    const repo = makeGitRepo("ff-review-esc");
    const spec = parseFactorySpec(`
version: "1"
name: review-esc-factory
macro: bugfix
guardrails:
  autoReview: true
  maxReviewCycles: 2
verification:
  autoDetect: false
`);
    const compiled = compileFactory(spec, repo);

    const rejectingHarness: AgentHarness = {
      provider: "mock",
      async runPhase(input: HarnessInput): Promise<HarnessResult> {
        if (input.prompt.includes("Automated PR Reviewer")) {
          return { success: true, output: "CHANGES_REQUESTED: Still failing style check" };
        }
        return { success: true, output: "fixed" };
      },
    };

    const record = await runTicket(compiled, { id: "PR-2", title: "Bad PR" }, rejectingHarness);
    expect(record.state).toBe("ESCALATED");
    expect(record.reviewApproved).toBe(false);
    expect(record.reviewCycles).toBe(2);
  });
});
