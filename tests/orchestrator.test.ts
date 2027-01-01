import { execSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { compileFactory, parseFactorySpec } from "../src/compiler/expander.js";
import type { AgentHarness, HarnessInput, HarnessResult } from "../src/harness/adapter.js";
import { runTicket } from "../src/runtime/orchestrator.js";
import { StateStore } from "../src/runtime/state-store.js";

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

describe("runTicket FSM orchestrator", () => {
  it("runs a ticket in an isolated worktree and persists DONE state", async () => {
    const repo = makeGitRepo("ff-run");
    const spec = parseFactorySpec(`
version: "1"
name: test-factory
macro: bugfix
verification:
  autoDetect: false
  commands:
    test: "node -e 'process.exit(0)'"
`);
    const compiled = compileFactory(spec, repo);
    const record = await runTicket(compiled, { id: "GH-1", title: "Fix login" });

    expect(record.state).toBe("DONE");
    expect(record.branch).toBe("factory/GH-1");
    expect(existsSync(record.worktreePath)).toBe(true);

    const store = new StateStore(repo);
    const saved = store.load(record.runId);
    expect(saved?.state).toBe("DONE");
  });

  it("retries on verification failure and escalates after maxRepairAttempts", async () => {
    const repo = makeGitRepo("ff-escalate");
    const spec = parseFactorySpec(`
version: "1"
name: test-factory
macro: bugfix
guardrails:
  maxRepairAttempts: 2
verification:
  autoDetect: false
  commands:
    test: "node -e 'process.exit(1)'"
`);
    const compiled = compileFactory(spec, repo);
    const phases: string[] = [];
    const spyHarness: AgentHarness = {
      provider: "mock",
      async runPhase(input: HarnessInput): Promise<HarnessResult> {
        phases.push(input.phase);
        return { success: true, output: "ok" };
      },
    };

    const record = await runTicket(compiled, { id: "GH-2", title: "Broken test" }, spyHarness);
    expect(record.state).toBe("ESCALATED");
    expect(record.repairAttempts).toBe(2);
    expect(phases).toEqual(["SPEC", "IMPLEMENT", "REPAIR", "REPAIR"]);
  });

  it("auto-pushes the worktree branch to origin when guardrails.autoPush is enabled", async () => {
    const bareRemote = path.join(tmpdir(), `ff-bare-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.git`);
    mkdirSync(bareRemote, { recursive: true });
    tempDirs.push(bareRemote);
    execSync("git init --bare", { cwd: bareRemote, stdio: "ignore" });

    const repo = makeGitRepo("ff-autopush");
    execSync(`git remote add origin "${bareRemote}"`, { cwd: repo, stdio: "ignore" });

    const spec = parseFactorySpec(`
version: "1"
name: autopush-factory
macro: bugfix
guardrails:
  autoPush: true
verification:
  autoDetect: false
`);
    const compiled = compileFactory(spec, repo);
    const record = await runTicket(compiled, { id: "GH-PUSH", title: "Auto push branch" });

    expect(record.state).toBe("DONE");
    expect(record.pushed).toBe(true);
    const remoteHeads = execSync("git ls-remote --heads origin factory/GH-PUSH", {
      cwd: repo,
      encoding: "utf8",
    });
    expect(remoteHeads).toContain("refs/heads/factory/GH-PUSH");
  });
});
