import { execSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseFactorySpec } from "../src/compiler/expander.js";
import type { AgentHarness, HarnessInput, HarnessResult } from "../src/harness/adapter.js";
import { evaluateFactory } from "../src/meta/evaluator.js";
import { tuneFactory } from "../src/meta/tuner.js";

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

describe("Phase 4: Meta-Evaluation & Self-Tuning", () => {
  it("evaluates a factory across benchmark tickets", async () => {
    const repo = makeGitRepo("ff-eval");
    const spec = parseFactorySpec(`
version: "1"
name: eval-factory
macro: bugfix
verification:
  autoDetect: false
`);
    const res = await evaluateFactory(spec, repo, [
      { id: "B-1", title: "Ticket 1" },
      { id: "B-2", title: "Ticket 2" },
    ]);

    expect(res.totalTickets).toBe(2);
    expect(res.passedTickets).toBe(2);
    expect(res.passRate).toBe(1);
    expect(res.score).toBe(100);
  });

  it("tunes factory guardrails when a repair attempt is needed to pass", async () => {
    const repo = makeGitRepo("ff-tune");
    const baseSpec = parseFactorySpec(`
version: "1"
name: tune-factory
macro: bugfix
guardrails:
  maxRepairAttempts: 0
verification:
  autoDetect: false
  commands:
    test: "test -f fixed.txt"
`);

    const repairOnRetryHarness: AgentHarness = {
      provider: "mock",
      async runPhase(input: HarnessInput): Promise<HarnessResult> {
        if (input.phase === "REPAIR") {
          writeFileSync(path.join(input.worktreePath, "fixed.txt"), "ok\n");
        }
        return { success: true, output: `ran ${input.phase}` };
      },
    };

    const tuned = await tuneFactory(
      baseSpec,
      repo,
      [{ id: "T-1", title: "Needs one repair" }],
      undefined,
      repairOnRetryHarness,
    );

    expect(tuned.bestEval.passRate).toBe(1);
    expect(tuned.bestSpec.guardrails.maxRepairAttempts).toBeGreaterThan(0);
  });
});
